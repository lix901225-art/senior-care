import { Injectable, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { UpdateUserDto } from './dto/update-user.dto.js';

@Injectable()
export class AuthService {
  private twilioClient: any = null;

  constructor(private prisma: PrismaService) {
    // Initialize Twilio if credentials are available
    const sid = process.env.TWILIO_ACCOUNT_SID;
    const token = process.env.TWILIO_AUTH_TOKEN;
    if (sid && token) {
      try {
        const twilio = require('twilio');
        this.twilioClient = twilio(sid, token);
        console.log('Twilio SMS enabled');
      } catch {
        console.log('Twilio SDK not available, using console.log for codes');
      }
    }
  }

  async sendCode(phone: string) {
    // Rate limit: 1 code per 60 seconds per phone
    const recentCode = await this.prisma.verificationCode.findFirst({
      where: {
        phone,
        createdAt: { gt: new Date(Date.now() - 60000) },
      },
    });
    if (recentCode) {
      throw new BadRequestException('请等待60秒后再试');
    }

    // Test mode: fixed code, no SMS
    const testPhone = process.env.TEST_PHONE;
    const testCode = process.env.TEST_CODE;
    const formattedPhone = phone.startsWith('+') ? phone : `+1${phone.replace(/\D/g, '')}`;

    if (testPhone && formattedPhone === testPhone) {
      const expiresAt = new Date(Date.now() + 5 * 60 * 1000);
      await this.prisma.verificationCode.create({
        data: { phone, code: testCode || '888888', expiresAt },
      });
      console.log(`TEST MODE: code ${testCode} for ${phone}`);
      return { success: true, message: '验证码已发送' };
    }

    // Real user flow
    const code = Math.floor(100000 + Math.random() * 900000).toString();
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000);

    await this.prisma.verificationCode.create({
      data: { phone, code, expiresAt },
    });

    const twilioPhone = process.env.TWILIO_PHONE_NUMBER;
    if (this.twilioClient && twilioPhone) {
      try {
        await this.twilioClient.messages.create({
          body: `【CareGo 乐活】您的验证码是：${code}，5分钟内有效。`,
          from: twilioPhone,
          to: formattedPhone,
        });
        console.log(`SMS sent to ${formattedPhone}`);
      } catch (err: any) {
        console.error(`Twilio SMS failed: ${err.message}`);
        console.log(`VERIFICATION CODE for ${phone}: ${code}`);
      }
    } else {
      console.log(`VERIFICATION CODE for ${phone}: ${code}`);
    }

    return { success: true, message: '验证码已发送' };
  }

  async verifyCode(phone: string, code: string) {
    const record = await this.prisma.verificationCode.findFirst({
      where: {
        phone,
        code,
        used: false,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!record) {
      throw new BadRequestException('验证码无效或已过期');
    }

    // Mark code as used
    await this.prisma.verificationCode.update({
      where: { id: record.id },
      data: { used: true },
    });

    // Find or create user
    let user = await this.prisma.user.findUnique({ where: { phone } });
    if (!user) {
      user = await this.prisma.user.create({
        data: { phone, phoneVerified: true },
      });
    } else {
      user = await this.prisma.user.update({
        where: { phone },
        data: { phoneVerified: true },
      });
    }

    return {
      token: user.id,
      user: this.formatUser(user),
    };
  }

  async getMe(token: string) {
    const user = await this.prisma.user.findUnique({ where: { id: token } });
    if (!user) {
      throw new BadRequestException('用户不存在');
    }
    return this.formatUser(user);
  }

  async updateMe(token: string, dto: UpdateUserDto) {
    const user = await this.prisma.user.findUnique({ where: { id: token } });
    if (!user) {
      throw new BadRequestException('用户不存在');
    }

    const updated = await this.prisma.user.update({
      where: { id: token },
      data: dto,
    });

    return this.formatUser(updated);
  }

  private formatUser(user: any) {
    return {
      id: user.id,
      phone: user.phone,
      phoneVerified: user.phoneVerified,
      language: user.language,
      region: user.region,
      homeAddress: user.homeAddress,
      homeLatitude: user.homeLatitude,
      homeLongitude: user.homeLongitude,
      points: user.points,
      streak: user.streak,
      lastCheckinAt: user.lastCheckinAt,
      nickname: user.nickname || `${user.region || '温哥华'}长者`,
      emergencyPhone: user.emergencyPhone,
      emergencyName: user.emergencyName,
      safetyAlertEnabled: user.safetyAlertEnabled,
      familyCode: user.familyCode,
      createdAt: user.createdAt,
    };
  }
}
