import { Injectable, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { getVancouverTodayBounds } from '../utils/vancouver-time.js';

@Injectable()
export class FamilyService {
  constructor(private prisma: PrismaService) {}

  async generateCode(token: string) {
    const user = await this.prisma.user.findUnique({ where: { id: token } });
    if (!user) {
      throw new BadRequestException('用户不存在');
    }

    // Generate random 4-digit code, ensure uniqueness
    let code: string;
    let exists = true;
    do {
      code = Math.floor(1000 + Math.random() * 9000).toString();
      const existing = await this.prisma.user.findUnique({
        where: { familyCode: code },
      });
      exists = !!existing && existing.id !== user.id;
    } while (exists);

    await this.prisma.user.update({
      where: { id: token },
      data: { familyCode: code },
    });

    return { code };
  }

  async bind(body: {
    code: string;
    familyPhone: string;
    familyName?: string;
    relationship?: string;
  }) {
    const senior = await this.prisma.user.findUnique({
      where: { familyCode: body.code },
    });
    if (!senior) {
      throw new BadRequestException('无效的绑定码');
    }

    const link = await this.prisma.familyLink.upsert({
      where: {
        seniorId_familyPhone: {
          seniorId: senior.id,
          familyPhone: body.familyPhone,
        },
      },
      update: {
        familyName: body.familyName,
        relationship: body.relationship || 'child',
      },
      create: {
        seniorId: senior.id,
        familyPhone: body.familyPhone,
        familyName: body.familyName,
        relationship: body.relationship || 'child',
      },
    });

    return {
      success: true,
      seniorId: link.seniorId,
      seniorRegion: senior.region,
    };
  }

  async getSenior(familyPhone: string) {
    const link = await this.prisma.familyLink.findFirst({
      where: { familyPhone },
      include: { senior: true },
    });
    if (!link) {
      throw new BadRequestException('未找到绑定关系');
    }

    const senior = link.senior;

    // Recent participations (last 5)
    const participations = await this.prisma.activityParticipation.findMany({
      where: { userId: senior.id },
      orderBy: { joinedAt: 'desc' },
      take: 5,
    });

    // Today's checkin status (Vancouver timezone)
    const { startUTC: todayStart } = getVancouverTodayBounds();
    const todayCheckin = await this.prisma.checkin.findFirst({
      where: {
        userId: senior.id,
        date: { gte: todayStart },
      },
    });

    // Unread family message count
    const unreadCount = await this.prisma.familyMessage.count({
      where: {
        seniorId: senior.id,
        fromFamily: true,
        read: false,
      },
    });

    return {
      nickname: senior.nickname || `${senior.region || '温哥华'}长者`,
      region: senior.region,
      points: senior.points,
      streak: senior.streak,
      lastCheckinAt: senior.lastCheckinAt,
      todayCheckedIn: !!todayCheckin,
      recentParticipations: participations,
      unreadMessageCount: unreadCount,
    };
  }

  async sendMessage(body: {
    seniorId: string;
    familyPhone: string;
    message: string;
  }) {
    await this.prisma.familyMessage.create({
      data: {
        seniorId: body.seniorId,
        familyPhone: body.familyPhone,
        message: body.message,
        fromFamily: true,
      },
    });
    return { success: true };
  }

  async getMessages(seniorId: string, token: string, limit: number) {
    // Determine if caller is the senior or family
    const senior = await this.prisma.user.findUnique({
      where: { id: token },
    });
    const isSenior = senior?.id === seniorId;

    const messages = await this.prisma.familyMessage.findMany({
      where: { seniorId },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });

    // Mark unread messages as read based on who is viewing
    if (isSenior) {
      // Senior is reading family messages
      await this.prisma.familyMessage.updateMany({
        where: { seniorId, fromFamily: true, read: false },
        data: { read: true },
      });
    } else {
      // Family is reading senior messages
      await this.prisma.familyMessage.updateMany({
        where: { seniorId, fromFamily: false, read: false },
        data: { read: true },
      });
    }

    return messages;
  }
}
