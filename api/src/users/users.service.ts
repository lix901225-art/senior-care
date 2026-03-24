import { Injectable, BadRequestException, NotFoundException, ConflictException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';

@Injectable()
export class UsersService {
  constructor(private prisma: PrismaService) {}

  async followUser(followerId: string, followingId: string) {
    if (followerId === followingId) {
      throw new BadRequestException('不能关注自己');
    }

    const target = await this.prisma.user.findUnique({ where: { id: followingId } });
    if (!target) throw new NotFoundException('用户不存在');

    const existing = await this.prisma.userFollow.findUnique({
      where: { followerId_followingId: { followerId, followingId } },
    });
    if (existing) throw new ConflictException('已经关注了');

    await this.prisma.userFollow.create({
      data: { followerId, followingId },
    });

    return { success: true, following: true };
  }

  async unfollowUser(followerId: string, followingId: string) {
    const existing = await this.prisma.userFollow.findUnique({
      where: { followerId_followingId: { followerId, followingId } },
    });
    if (!existing) throw new NotFoundException('未找到关注记录');

    await this.prisma.userFollow.delete({
      where: { followerId_followingId: { followerId, followingId } },
    });

    return { success: true, following: false };
  }

  async getFollowing(userId: string) {
    const follows = await this.prisma.userFollow.findMany({
      where: { followerId: userId },
      include: {
        followingUser: {
          select: {
            id: true,
            nickname: true,
            phone: true,
            _count: { select: { createdActivities: true } },
          },
        },
      },
    });

    return follows.map(f => ({
      id: f.followingUser.id,
      nickname: f.followingUser.nickname || ('用户' + f.followingUser.phone.slice(-4)),
      activitiesCreated: f.followingUser._count.createdActivities,
      followedAt: f.createdAt,
    }));
  }

  async getFollowingActivities(userId: string) {
    const follows = await this.prisma.userFollow.findMany({
      where: { followerId: userId },
      select: { followingId: true },
    });

    const followingIds = follows.map(f => f.followingId);
    if (followingIds.length === 0) return [];

    const activities = await this.prisma.activity.findMany({
      where: {
        createdByUserId: { in: followingIds },
        isActive: true,
        startTime: { gte: new Date() },
      },
      include: {
        venue: true,
        createdBy: { select: { id: true, nickname: true, phone: true } },
        _count: { select: { registrations: true } },
      },
      orderBy: { startTime: 'asc' },
      take: 20,
    });

    return activities.map(a => ({
      ...a,
      registrationCount: a._count.registrations,
    }));
  }

  async getUserProfile(userId: string, viewerId?: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        nickname: true,
        phone: true,
        _count: {
          select: {
            createdActivities: true,
            followers: true,
            following: true,
          },
        },
      },
    });
    if (!user) throw new NotFoundException('用户不存在');

    let isFollowing = false;
    if (viewerId && viewerId !== userId) {
      const follow = await this.prisma.userFollow.findUnique({
        where: { followerId_followingId: { followerId: viewerId, followingId: userId } },
      });
      isFollowing = !!follow;
    }

    return {
      id: user.id,
      nickname: user.nickname || ('用户' + user.phone.slice(-4)),
      activitiesCreated: user._count.createdActivities,
      followersCount: user._count.followers,
      followingCount: user._count.following,
      isFollowing,
    };
  }
}
