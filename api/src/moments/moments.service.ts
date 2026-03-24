import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';

@Injectable()
export class MomentsService {
  constructor(private prisma: PrismaService) {}

  async createMoment(token: string, data: {
    content: string;
    imageUrls?: string[];
    activityId?: string;
  }) {
    const user = await this.prisma.user.findUnique({ where: { id: token } });
    if (!user) throw new BadRequestException('用户不存在');

    if (!data.content?.trim()) throw new BadRequestException('内容不能为空');
    if (data.content.length > 500) throw new BadRequestException('内容最多500字');

    const moment = await this.prisma.moment.create({
      data: {
        userId: user.id,
        content: data.content.trim(),
        imageUrls: data.imageUrls || [],
        activityId: data.activityId || null,
      },
      include: {
        user: { select: { id: true, nickname: true, phone: true } },
        _count: { select: { likes: true, comments: true } },
      },
    });

    return this.formatMoment(moment, user.id);
  }

  async getMoments(token: string, options: {
    page?: number;
    limit?: number;
    followingOnly?: boolean;
    userId?: string;
  } = {}) {
    const { page = 1, limit = 20, followingOnly, userId } = options;
    const offset = (page - 1) * limit;

    const currentUser = token
      ? await this.prisma.user.findUnique({ where: { id: token } })
      : null;

    const where: any = {};

    if (userId) {
      where.userId = userId;
    } else if (followingOnly && currentUser) {
      const follows = await this.prisma.userFollow.findMany({
        where: { followerId: currentUser.id },
        select: { followingId: true },
      });
      const followingIds = follows.map(f => f.followingId);
      if (currentUser) followingIds.push(currentUser.id);
      where.userId = { in: followingIds };
    }

    const [moments, total] = await Promise.all([
      this.prisma.moment.findMany({
        where,
        include: {
          user: { select: { id: true, nickname: true, phone: true } },
          _count: { select: { likes: true, comments: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: offset,
        take: limit,
      }),
      this.prisma.moment.count({ where }),
    ]);

    // Check which ones current user has liked
    let likedIds = new Set<string>();
    if (currentUser) {
      const likes = await this.prisma.momentLike.findMany({
        where: {
          momentId: { in: moments.map(m => m.id) },
          userId: currentUser.id,
        },
      });
      likedIds = new Set(likes.map(l => l.momentId));
    }

    return {
      data: moments.map(m => ({
        ...this.formatMoment(m, currentUser?.id),
        isLiked: likedIds.has(m.id),
      })),
      meta: { total, page, limit, hasMore: offset + limit < total },
    };
  }

  async likeMoment(momentId: string, token: string) {
    const user = await this.prisma.user.findUnique({ where: { id: token } });
    if (!user) throw new BadRequestException('用户不存在');

    const moment = await this.prisma.moment.findUnique({ where: { id: momentId } });
    if (!moment) throw new NotFoundException('瞬间不存在');

    const existing = await this.prisma.momentLike.findUnique({
      where: { momentId_userId: { momentId, userId: user.id } },
    });

    if (existing) {
      // Already liked — toggle off
      await this.prisma.momentLike.delete({
        where: { momentId_userId: { momentId, userId: user.id } },
      });
      const count = await this.prisma.momentLike.count({ where: { momentId } });
      return { liked: false, likeCount: count };
    }

    await this.prisma.momentLike.create({ data: { momentId, userId: user.id } });
    const count = await this.prisma.momentLike.count({ where: { momentId } });
    return { liked: true, likeCount: count };
  }

  async unlikeMoment(momentId: string, token: string) {
    const user = await this.prisma.user.findUnique({ where: { id: token } });
    if (!user) throw new BadRequestException('用户不存在');

    await this.prisma.momentLike.deleteMany({
      where: { momentId, userId: user.id },
    });

    const count = await this.prisma.momentLike.count({ where: { momentId } });
    return { liked: false, likeCount: count };
  }

  async addMomentComment(momentId: string, token: string, content: string) {
    const user = await this.prisma.user.findUnique({ where: { id: token } });
    if (!user) throw new BadRequestException('用户不存在');

    const moment = await this.prisma.moment.findUnique({ where: { id: momentId } });
    if (!moment) throw new NotFoundException('瞬间不存在');

    if (!content?.trim()) throw new BadRequestException('评论不能为空');

    const comment = await this.prisma.momentComment.create({
      data: {
        momentId,
        userId: user.id,
        content: content.trim(),
      },
      include: {
        user: { select: { id: true, nickname: true, phone: true } },
      },
    });

    return {
      id: comment.id,
      userId: comment.userId,
      nickname: comment.user.nickname || ('用户' + comment.user.phone.slice(-4)),
      content: comment.content,
      createdAt: comment.createdAt,
    };
  }

  async getMomentComments(momentId: string) {
    const moment = await this.prisma.moment.findUnique({ where: { id: momentId } });
    if (!moment) throw new NotFoundException('瞬间不存在');

    const comments = await this.prisma.momentComment.findMany({
      where: { momentId },
      include: { user: { select: { id: true, nickname: true, phone: true } } },
      orderBy: { createdAt: 'asc' },
    });

    return comments.map(c => ({
      id: c.id,
      userId: c.userId,
      nickname: c.user.nickname || ('用户' + c.user.phone.slice(-4)),
      content: c.content,
      createdAt: c.createdAt,
    }));
  }

  private formatMoment(moment: any, currentUserId?: string) {
    return {
      id: moment.id,
      userId: moment.userId,
      nickname: moment.user.nickname || ('用户' + moment.user.phone.slice(-4)),
      content: moment.content,
      imageUrls: moment.imageUrls,
      activityId: moment.activityId,
      likeCount: moment._count.likes,
      commentCount: moment._count.comments,
      isOwner: moment.userId === currentUserId,
      createdAt: moment.createdAt,
    };
  }
}
