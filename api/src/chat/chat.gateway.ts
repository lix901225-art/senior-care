import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  OnGatewayConnection,
  OnGatewayDisconnect,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { PrismaService } from '../prisma/prisma.service.js';

@WebSocketGateway({ cors: { origin: '*' } })
export class ChatGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer() server!: Server;

  private roomUsers = new Map<string, Set<string>>();

  constructor(private prisma: PrismaService) {}

  handleConnection(client: Socket) {
    const room = client.handshake.query.room as string;
    const userId = client.handshake.query.userId as string;
    if (room) {
      client.join(room);
      if (!this.roomUsers.has(room)) this.roomUsers.set(room, new Set());
      this.roomUsers.get(room)!.add(userId || client.id);
      this.server.to(room).emit('onlineCount', this.roomUsers.get(room)!.size);
    }
  }

  handleDisconnect(client: Socket) {
    const room = client.handshake.query.room as string;
    const userId = client.handshake.query.userId as string;
    if (room && this.roomUsers.has(room)) {
      this.roomUsers.get(room)!.delete(userId || client.id);
      this.server.to(room).emit('onlineCount', this.roomUsers.get(room)!.size);
    }
  }

  @SubscribeMessage('sendMessage')
  async handleMessage(
    client: Socket,
    payload: {
      room: string;
      userId: string;
      nickname: string;
      message: string;
    },
  ) {
    const msg = await this.prisma.chatMessage.create({
      data: {
        room: payload.room,
        userId: payload.userId,
        nickname: payload.nickname,
        message: payload.message,
      },
    });
    this.server.to(payload.room).emit('newMessage', {
      id: msg.id,
      nickname: msg.nickname,
      message: msg.message,
      createdAt: msg.createdAt,
    });
  }

  getRoomOnlineCount(room: string): number {
    return this.roomUsers.get(room)?.size || 0;
  }
}
