import { Injectable, BadRequestException, NotFoundException, ConflictException, ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';

@Injectable()
export class GroupsService {
  constructor(private prisma: PrismaService) {}

  async createGroup(token: string, data: {
    name: string;
    description?: string;
    category: string;
    region?: string;
    maxMembers?: number;
  }) {
    const user = await this.prisma.user.findUnique({ where: { id: token } });
    if (!user) throw new BadRequestException('用户不存在');

    if (!data.name?.trim()) throw new BadRequestException('群名不能为空');
    if (!data.category) throw new BadRequestException('请选择群类型');

    const group = await this.prisma.$transaction(async (tx) => {
      const g = await tx.group.create({
        data: {
          name: data.name.trim(),
          description: data.description,
          ownerId: user.id,
          category: data.category,
          region: data.region as any || undefined,
          maxMembers: data.maxMembers || 50,
        },
      });
      // Automatically join as admin
      await tx.groupMember.create({
        data: { groupId: g.id, userId: user.id, role: 'admin' },
      });
      return g;
    });

    return this.getGroupDetail(group.id, token);
  }

  async getGroups(token: string, options: {
    page?: number;
    limit?: number;
    search?: string;
    category?: string;
    region?: string;
  } = {}) {
    const { page = 1, limit = 20, search, category, region } = options;
    const offset = (page - 1) * limit;

    const where: any = { isActive: true };
    if (category) where.category = category;
    if (region) where.region = region;
    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { description: { contains: search, mode: 'insensitive' } },
      ];
    }

    const [groups, total] = await Promise.all([
      this.prisma.group.findMany({
        where,
        include: {
          owner: { select: { id: true, nickname: true, phone: true } },
          _count: { select: { members: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: offset,
        take: limit,
      }),
      this.prisma.group.count({ where }),
    ]);

    const currentUser = token
      ? await this.prisma.user.findUnique({ where: { id: token } })
      : null;

    let membershipSet = new Set<string>();
    if (currentUser) {
      const memberships = await this.prisma.groupMember.findMany({
        where: {
          userId: currentUser.id,
          groupId: { in: groups.map(g => g.id) },
        },
      });
      membershipSet = new Set(memberships.map(m => m.groupId));
    }

    return {
      data: groups.map(g => ({
        id: g.id,
        name: g.name,
        description: g.description,
        imageUrl: g.imageUrl,
        category: g.category,
        region: g.region,
        maxMembers: g.maxMembers,
        memberCount: g._count.members,
        ownerNickname: g.owner.nickname || ('用户' + g.owner.phone.slice(-4)),
        isMember: membershipSet.has(g.id),
        createdAt: g.createdAt,
      })),
      meta: { total, page, limit, hasMore: offset + limit < total },
    };
  }

  async getGroupDetail(groupId: string, token?: string) {
    const group = await this.prisma.group.findUnique({
      where: { id: groupId },
      include: {
        owner: { select: { id: true, nickname: true, phone: true } },
        _count: { select: { members: true } },
      },
    });
    if (!group) throw new NotFoundException('群组不存在');

    const currentUser = token
      ? await this.prisma.user.findUnique({ where: { id: token } })
      : null;

    let membership: { id: string; userId: string; joinedAt: Date; role: string; groupId: string } | null = null;
    if (currentUser) {
      membership = await this.prisma.groupMember.findUnique({
        where: { groupId_userId: { groupId, userId: currentUser.id } },
      });
    }

    return {
      id: group.id,
      name: group.name,
      description: group.description,
      imageUrl: group.imageUrl,
      category: group.category,
      region: group.region,
      maxMembers: group.maxMembers,
      memberCount: group._count.members,
      ownerNickname: group.owner.nickname || ('用户' + group.owner.phone.slice(-4)),
      ownerId: group.ownerId,
      isMember: !!membership,
      isAdmin: membership?.role === 'admin',
      isOwner: group.ownerId === currentUser?.id,
      createdAt: group.createdAt,
    };
  }

  async joinGroup(groupId: string, token: string) {
    const user = await this.prisma.user.findUnique({ where: { id: token } });
    if (!user) throw new BadRequestException('用户不存在');

    const group = await this.prisma.group.findUnique({
      where: { id: groupId },
      include: { _count: { select: { members: true } } },
    });
    if (!group) throw new NotFoundException('群组不存在');

    if (group._count.members >= group.maxMembers) {
      throw new BadRequestException('群已满');
    }

    const existing = await this.prisma.groupMember.findUnique({
      where: { groupId_userId: { groupId, userId: user.id } },
    });
    if (existing) throw new ConflictException('已经在群里了');

    await this.prisma.groupMember.create({
      data: { groupId, userId: user.id, role: 'member' },
    });

    return { success: true, memberCount: group._count.members + 1 };
  }

  async leaveGroup(groupId: string, token: string) {
    const user = await this.prisma.user.findUnique({ where: { id: token } });
    if (!user) throw new BadRequestException('用户不存在');

    const group = await this.prisma.group.findUnique({ where: { id: groupId } });
    if (!group) throw new NotFoundException('群组不存在');

    if (group.ownerId === user.id) {
      throw new ForbiddenException('群主不能退群，可以解散群组');
    }

    await this.prisma.groupMember.deleteMany({
      where: { groupId, userId: user.id },
    });

    return { success: true };
  }

  async getMembers(groupId: string) {
    const group = await this.prisma.group.findUnique({ where: { id: groupId } });
    if (!group) throw new NotFoundException('群组不存在');

    const members = await this.prisma.groupMember.findMany({
      where: { groupId },
      include: {
        user: { select: { id: true, nickname: true, phone: true } },
      },
      orderBy: [{ role: 'asc' }, { joinedAt: 'asc' }],
    });

    return members.map(m => ({
      userId: m.userId,
      nickname: m.user.nickname || ('用户' + m.user.phone.slice(-4)),
      role: m.role,
      joinedAt: m.joinedAt,
    }));
  }

  async sendMessage(groupId: string, token: string, content: string, imageUrl?: string) {
    const user = await this.prisma.user.findUnique({ where: { id: token } });
    if (!user) throw new BadRequestException('用户不存在');

    // Check membership
    const membership = await this.prisma.groupMember.findUnique({
      where: { groupId_userId: { groupId, userId: user.id } },
    });
    if (!membership) throw new ForbiddenException('需要先加入群组才能发消息');

    if (!content?.trim()) throw new BadRequestException('消息不能为空');

    const message = await this.prisma.groupMessage.create({
      data: {
        groupId,
        userId: user.id,
        content: content.trim(),
        imageUrl,
      },
      include: {
        user: { select: { id: true, nickname: true, phone: true } },
      },
    });

    return {
      id: message.id,
      userId: message.userId,
      nickname: message.user.nickname || ('用户' + message.user.phone.slice(-4)),
      content: message.content,
      imageUrl: message.imageUrl,
      createdAt: message.createdAt,
    };
  }

  async getMessages(groupId: string, token: string, options: { page?: number; limit?: number } = {}) {
    const group = await this.prisma.group.findUnique({ where: { id: groupId } });
    if (!group) throw new NotFoundException('群组不存在');

    const { page = 1, limit = 50 } = options;

    const messages = await this.prisma.groupMessage.findMany({
      where: { groupId },
      include: {
        user: { select: { id: true, nickname: true, phone: true } },
      },
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
    });

    const currentUser = token
      ? await this.prisma.user.findUnique({ where: { id: token } })
      : null;

    return messages.reverse().map(m => ({
      id: m.id,
      userId: m.userId,
      nickname: m.user.nickname || ('用户' + m.user.phone.slice(-4)),
      content: m.content,
      imageUrl: m.imageUrl,
      isOwn: m.userId === currentUser?.id,
      createdAt: m.createdAt,
    }));
  }
}
