import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { ChatGateway } from './chat.gateway.js';

const STATIC_ROOMS = [
  'zh',
  'yue',
  'en',
  'pa',
  'tl',
  'gardening',
  'cooking',
  'health',
  'travel',
  'grandkids',
];

@Injectable()
export class ChatService {
  constructor(
    private prisma: PrismaService,
    private chatGateway: ChatGateway,
  ) {}

  async getHistory(room: string, limit: number) {
    const messages = await this.prisma.chatMessage.findMany({
      where: { room },
      orderBy: { createdAt: 'desc' },
      take: limit,
      select: {
        id: true,
        nickname: true,
        message: true,
        createdAt: true,
      },
    });
    return messages;
  }

  getRooms() {
    return STATIC_ROOMS.map((room) => ({
      room,
      onlineCount: this.chatGateway.getRoomOnlineCount(room),
    }));
  }
}
