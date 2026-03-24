import { Controller, Get, Post, Delete, Param, Query, Body, BadRequestException } from '@nestjs/common';
import { MomentsService } from './moments.service.js';

@Controller('moments')
export class MomentsController {
  constructor(private readonly momentsService: MomentsService) {}

  @Post()
  async create(
    @Query('token') token: string,
    @Body() body: { content: string; imageUrls?: string[]; activityId?: string },
  ) {
    if (!token) throw new BadRequestException('token is required');
    return this.momentsService.createMoment(token, body);
  }

  @Get()
  async findAll(
    @Query('token') token: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('followingOnly') followingOnly?: string,
    @Query('userId') userId?: string,
  ) {
    return this.momentsService.getMoments(token, {
      page: page ? parseInt(page) : 1,
      limit: limit ? parseInt(limit) : 20,
      followingOnly: followingOnly === 'true',
      userId,
    });
  }

  @Post(':id/like')
  async like(@Param('id') id: string, @Query('token') token: string) {
    if (!token) throw new BadRequestException('token is required');
    return this.momentsService.likeMoment(id, token);
  }

  @Delete(':id/like')
  async unlike(@Param('id') id: string, @Query('token') token: string) {
    if (!token) throw new BadRequestException('token is required');
    return this.momentsService.unlikeMoment(id, token);
  }

  @Post(':id/comments')
  async addComment(
    @Param('id') id: string,
    @Query('token') token: string,
    @Body() body: { content: string },
  ) {
    if (!token) throw new BadRequestException('token is required');
    if (!body?.content) throw new BadRequestException('content is required');
    return this.momentsService.addMomentComment(id, token, body.content);
  }

  @Get(':id/comments')
  async getComments(@Param('id') id: string) {
    return this.momentsService.getMomentComments(id);
  }
}
