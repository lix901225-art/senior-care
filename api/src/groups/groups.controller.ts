import { Controller, Get, Post, Delete, Param, Query, Body, BadRequestException } from '@nestjs/common';
import { GroupsService } from './groups.service.js';

@Controller('groups')
export class GroupsController {
  constructor(private readonly groupsService: GroupsService) {}

  @Post()
  async create(
    @Query('token') token: string,
    @Body() body: { name: string; description?: string; category: string; region?: string; maxMembers?: number },
  ) {
    if (!token) throw new BadRequestException('token is required');
    return this.groupsService.createGroup(token, body);
  }

  @Get()
  async findAll(
    @Query('token') token: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('category') category?: string,
    @Query('region') region?: string,
  ) {
    return this.groupsService.getGroups(token, {
      page: page ? parseInt(page) : 1,
      limit: limit ? parseInt(limit) : 20,
      search,
      category,
      region,
    });
  }

  @Get(':id')
  async findOne(@Param('id') id: string, @Query('token') token?: string) {
    return this.groupsService.getGroupDetail(id, token);
  }

  @Post(':id/join')
  async join(@Param('id') id: string, @Query('token') token: string) {
    if (!token) throw new BadRequestException('token is required');
    return this.groupsService.joinGroup(id, token);
  }

  @Delete(':id/leave')
  async leave(@Param('id') id: string, @Query('token') token: string) {
    if (!token) throw new BadRequestException('token is required');
    return this.groupsService.leaveGroup(id, token);
  }

  @Get(':id/members')
  async getMembers(@Param('id') id: string) {
    return this.groupsService.getMembers(id);
  }

  @Post(':id/messages')
  async sendMessage(
    @Param('id') id: string,
    @Query('token') token: string,
    @Body() body: { content: string; imageUrl?: string },
  ) {
    if (!token) throw new BadRequestException('token is required');
    if (!body?.content) throw new BadRequestException('content is required');
    return this.groupsService.sendMessage(id, token, body.content, body.imageUrl);
  }

  @Get(':id/messages')
  async getMessages(
    @Param('id') id: string,
    @Query('token') token: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.groupsService.getMessages(id, token, {
      page: page ? parseInt(page) : 1,
      limit: limit ? parseInt(limit) : 50,
    });
  }
}
