import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { getVancouverTodayBounds } from '../utils/vancouver-time.js';

@Injectable()
export class AdminService {
  constructor(private readonly prisma: PrismaService) {}

  async getStats() {
    const { startUTC: today } = getVancouverTodayBounds();

    const [totalUsers, totalActivities, totalVenues, todayCheckins] =
      await Promise.all([
        this.prisma.user.count(),
        this.prisma.activity.count({ where: { isActive: true } }),
        this.prisma.activityVenue.count(),
        this.prisma.checkin.count({
          where: { date: { gte: today } },
        }),
      ]);

    const activitiesByRegion = await this.prisma.activity.groupBy({
      by: ['venueId'],
      where: { isActive: true },
      _count: true,
    });

    // Get venue regions for activity grouping
    const venueIds = activitiesByRegion
      .map((a) => a.venueId)
      .filter((id): id is string => id !== null);
    const venues = await this.prisma.activityVenue.findMany({
      where: { id: { in: venueIds } },
      select: { id: true, region: true },
    });
    const venueRegionMap = new Map(venues.map((v) => [v.id, v.region]));

    const activityRegionCounts: Record<string, number> = {};
    for (const entry of activitiesByRegion) {
      const region = entry.venueId
        ? venueRegionMap.get(entry.venueId) || 'UNKNOWN'
        : 'NO_VENUE';
      activityRegionCounts[region] =
        (activityRegionCounts[region] || 0) + entry._count;
    }

    const usersByRegion = await this.prisma.user.groupBy({
      by: ['region'],
      _count: true,
    });

    return {
      totalUsers,
      totalActivities,
      totalVenues,
      todayActiveUsers: todayCheckins,
      activitiesByRegion: activityRegionCounts,
      usersByRegion: usersByRegion.map((u) => ({
        region: u.region || 'UNKNOWN',
        count: u._count,
      })),
    };
  }

  async getActivities(page: number, reportedOnly: boolean) {
    const pageSize = 20;
    const skip = (Math.max(page, 1) - 1) * pageSize;

    const where = reportedOnly
      ? { reportCount: { gt: 0 } }
      : {};

    const [activities, total] = await Promise.all([
      this.prisma.activity.findMany({
        where,
        skip,
        take: pageSize,
        orderBy: reportedOnly
          ? { reportCount: 'desc' }
          : { createdAt: 'desc' },
        include: {
          venue: { select: { name: true, region: true } },
        },
      }),
      this.prisma.activity.count({ where }),
    ]);

    return {
      activities,
      total,
      page: Math.max(page, 1),
      totalPages: Math.ceil(total / pageSize),
    };
  }

  async updateActivity(id: string, data: { isActive?: boolean }) {
    return this.prisma.activity.update({
      where: { id },
      data: {
        ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
      },
    });
  }

  async getVenues(lowQuality: boolean) {
    const where = lowQuality ? { completenessScore: { lt: 60 } } : {};

    return this.prisma.activityVenue.findMany({
      where,
      orderBy: lowQuality
        ? { completenessScore: 'asc' }
        : { createdAt: 'desc' },
      include: {
        _count: { select: { activities: true } },
      },
    });
  }

  async getUsers() {
    const [totalUsers, usersByRegion, totalPoints, recentUsers] =
      await Promise.all([
        this.prisma.user.count(),
        this.prisma.user.groupBy({
          by: ['region'],
          _count: true,
        }),
        this.prisma.user.aggregate({
          _sum: { points: true },
        }),
        this.prisma.user.findMany({
          orderBy: { createdAt: 'desc' },
          take: 10,
          select: {
            id: true,
            phone: true,
            nickname: true,
            region: true,
            points: true,
            createdAt: true,
          },
        }),
      ]);

    return {
      totalUsers,
      totalPoints: totalPoints._sum.points || 0,
      usersByRegion: usersByRegion.map((u) => ({
        region: u.region || 'UNKNOWN',
        count: u._count,
      })),
      recentRegistrations: recentUsers,
    };
  }
}
