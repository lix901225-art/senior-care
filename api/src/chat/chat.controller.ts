import { Controller, Get, Query } from '@nestjs/common';
import { ChatService } from './chat.service.js';

@Controller('chat')
export class ChatController {
  constructor(private chatService: ChatService) {}

  @Get('history')
  getHistory(
    @Query('room') room: string,
    @Query('limit') limit?: string,
  ) {
    return this.chatService.getHistory(room, limit ? parseInt(limit, 10) : 50);
  }

  @Get('rooms')
  getRooms() {
    return this.chatService.getRooms();
  }
}
