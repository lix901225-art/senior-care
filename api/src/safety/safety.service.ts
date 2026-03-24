import { Injectable, BadRequestException, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';

@Injectable()
export class SafetyService {
  private readonly logger = new Logger(SafetyService.name);

  constructor(private prisma: PrismaService) {}

  async scheduleAlert(token: string) {
    const user = await this.prisma.user.findUnique({ where: { id: token } });
    if (!user) {
      throw new BadRequestException('用户不存在');
    }

    if (user.safetyAlertEnabled && user.emergencyPhone) {
      this.logger.log(
        `Safety alert scheduled for [${user.nickname || user.phone}] — emergency contact: ${user.emergencyName || 'N/A'} (${user.emergencyPhone})`,
      );
      return {
        success: true,
        message: '安全提醒已设置',
        emergencyContact: user.emergencyName,
      };
    }

    return {
      success: false,
      message: '未启用安全提醒或未设置紧急联系人',
    };
  }

  async arrived(token: string) {
    const user = await this.prisma.user.findUnique({ where: { id: token } });
    if (!user) {
      throw new BadRequestException('用户不存在');
    }

    this.logger.log(
      `User [${user.nickname || user.phone}] arrived safely, alert cancelled`,
    );

    return {
      success: true,
      message: '已确认安全到达',
    };
  }

  /**
   * Send SOS SMS via Twilio to the user's emergency contact.
   * Message includes a Google Maps link to the user's current location.
   */
  async sendSosAlert(
    token: string,
    lat: number,
    lng: number,
    venueName?: string,
  ) {
    const user = await this.prisma.user.findUnique({ where: { id: token } });
    if (!user) {
      throw new BadRequestException('用户不存在');
    }

    if (!user.emergencyPhone) {
      return {
        success: false,
        message: '未设置紧急联系人',
      };
    }

    const mapLink = `https://maps.google.com/?q=${lat.toFixed(6)},${lng.toFixed(6)}`;
    const userName = user.nickname || '您的家人';
    const destination = venueName ? `去${venueName}` : '外出';

    // Build message in Chinese (primary) with location link
    const message = `⚠️ CareGo紧急提醒：${userName}在${destination}途中遇到困难，需要帮助。\n当前位置：${mapLink}\n请尽快联系他/她。`;

    const accountSid = process.env.TWILIO_ACCOUNT_SID;
    const authToken = process.env.TWILIO_AUTH_TOKEN;
    const fromPhone = process.env.TWILIO_PHONE_NUMBER;

    if (!accountSid || !authToken || !fromPhone) {
      this.logger.warn('Twilio not configured, logging SOS instead');
      this.logger.warn(`SOS from ${user.phone}: ${message}`);
      return {
        success: true,
        message: 'SOS已记录（短信服务配置中）',
        mapLink,
        emergencyPhone: user.emergencyPhone,
        emergencyName: user.emergencyName,
      };
    }

    try {
      // Use Twilio REST API directly (no SDK dependency needed)
      const twilioUrl = `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`;
      const auth = Buffer.from(`${accountSid}:${authToken}`).toString('base64');

      const body = new URLSearchParams({
        To: user.emergencyPhone,
        From: fromPhone,
        Body: message,
      });

      const res = await fetch(twilioUrl, {
        method: 'POST',
        headers: {
          'Authorization': `Basic ${auth}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: body.toString(),
      });

      if (res.ok) {
        this.logger.log(`SOS SMS sent to ${user.emergencyPhone} for user ${user.phone}`);
        return {
          success: true,
          message: '已发送紧急短信给您的家人',
          mapLink,
          emergencyPhone: user.emergencyPhone,
          emergencyName: user.emergencyName,
        };
      } else {
        const err = await res.text();
        this.logger.error(`Twilio SMS failed: ${err}`);
        return {
          success: false,
          message: '短信发送失败，请直接拨打电话',
          mapLink,
          emergencyPhone: user.emergencyPhone,
          emergencyName: user.emergencyName,
        };
      }
    } catch (err) {
      this.logger.error(`Twilio error: ${(err as Error).message}`);
      return {
        success: false,
        message: '短信发送失败，请直接拨打电话',
        mapLink,
        emergencyPhone: user.emergencyPhone,
        emergencyName: user.emergencyName,
      };
    }
  }
}
