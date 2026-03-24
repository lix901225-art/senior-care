import { Injectable, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { Region } from '@prisma/client';
import {
  getVancouverTodayBounds,
  getVancouverDateString,
  getVancouverDayBounds,
} from '../utils/vancouver-time.js';

@Injectable()
export class CheckinService {
  constructor(private prisma: PrismaService) {}

  async checkin(token: string) {
    const user = await this.prisma.user.findUnique({ where: { id: token } });
    if (!user) {
      throw new BadRequestException('用户不存在');
    }

    // Check if already checked in today (Vancouver timezone)
    const { startUTC: todayStart, endUTC: todayEnd } = getVancouverTodayBounds();

    const existing = await this.prisma.checkin.findFirst({
      where: {
        userId: user.id,
        date: { gte: todayStart, lte: todayEnd },
      },
    });

    if (existing) {
      return {
        alreadyCheckedIn: true,
        points: user.points,
        streak: user.streak,
      };
    }

    // Calculate streak using Vancouver dates
    let newStreak = 1;
    if (user.lastCheckinAt) {
      // Get yesterday's bounds in Vancouver timezone
      const yesterdayDate = new Date(todayStart.getTime() - 1000); // 1s before today's Vancouver midnight
      const yesterdayStr = getVancouverDateString(yesterdayDate);
      const { startUTC: yesterdayStart, endUTC: yesterdayEnd } = getVancouverDayBounds(yesterdayStr);

      const lastCheckinTime = new Date(user.lastCheckinAt).getTime();
      if (lastCheckinTime >= yesterdayStart.getTime() && lastCheckinTime <= yesterdayEnd.getTime()) {
        newStreak = user.streak + 1;
      }
    }

    // Bonus points for 7+ day streaks
    const pointsEarned = newStreak >= 7 ? 20 : 10;

    // Create checkin and update user in a transaction
    const [, updatedUser] = await this.prisma.$transaction([
      this.prisma.checkin.create({
        data: {
          userId: user.id,
          points: pointsEarned,
          date: new Date(),
        },
      }),
      this.prisma.user.update({
        where: { id: user.id },
        data: {
          points: user.points + pointsEarned,
          streak: newStreak,
          lastCheckinAt: new Date(),
        },
      }),
    ]);

    return {
      checkedIn: true,
      pointsEarned,
      totalPoints: updatedUser.points,
      streak: updatedUser.streak,
    };
  }

  async getLeaderboard(region?: string, token?: string) {
    const weekAgo = new Date();
    weekAgo.setDate(weekAgo.getDate() - 7);

    const topUsers = await this.prisma.user.findMany({
      where: {
        ...(region ? { region: region as Region } : {}),
        checkins: { some: { date: { gte: weekAgo } } },
      },
      include: {
        checkins: {
          where: { date: { gte: weekAgo } },
          select: { points: true },
        },
      },
      orderBy: { points: 'desc' },
      take: 10,
    });

    const leaderboard = topUsers.slice(0, 5).map((u, i) => ({
      rank: i + 1,
      region: u.region || 'OTHER',
      points: u.points,
      streak: u.streak,
      weeklyPoints: u.checkins.reduce((sum, c) => sum + c.points, 0),
      label: `${u.region || '温哥华'}长者`,
    }));

    let userRank = 0;
    let userPoints = 0;
    if (token) {
      const allRanked = topUsers.map((u) => u.id);
      const idx = allRanked.indexOf(token);
      userRank = idx >= 0 ? idx + 1 : topUsers.length + 1;
      const currentUser = await this.prisma.user.findUnique({
        where: { id: token },
        select: { points: true },
      });
      userPoints = currentUser?.points || 0;
    }

    return { leaderboard, userRank, userPoints };
  }

  async getHistory(token: string, days: number = 30) {
    const user = await this.prisma.user.findUnique({ where: { id: token } });
    if (!user) {
      throw new BadRequestException('用户不存在');
    }

    const since = new Date();
    since.setDate(since.getDate() - days);

    const checkins = await this.prisma.checkin.findMany({
      where: {
        userId: user.id,
        date: { gte: since },
      },
      orderBy: { date: 'desc' },
    });

    const dates = checkins.map((c) => {
      const d = new Date(c.date);
      return d.toISOString().split('T')[0];
    });

    return {
      checkins,
      dates,
      currentStreak: user.streak,
      totalPoints: user.points,
    };
  }
}
