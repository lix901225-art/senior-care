import {
  Controller,
  Get,
  Patch,
  Param,
  Query,
  Body,
  UnauthorizedException,
} from '@nestjs/common';
import { AdminService } from './admin.service.js';

@Controller('admin')
export class AdminController {
  constructor(private readonly service: AdminService) {}

  private checkAuth(pwd: string) {
    if (pwd !== process.env.ADMIN_PASSWORD) {
      throw new UnauthorizedException('Invalid password');
    }
  }

  @Get('stats')
  async getStats(@Query('pwd') pwd: string) {
    this.checkAuth(pwd);
    return this.service.getStats();
  }

  @Get('activities')
  async getActivities(
    @Query('pwd') pwd: string,
    @Query('page') page?: string,
    @Query('reported') reported?: string,
  ) {
    this.checkAuth(pwd);
    return this.service.getActivities(
      parseInt(page || '1'),
      reported === 'true',
    );
  }

  @Patch('activities/:id')
  async updateActivity(
    @Param('id') id: string,
    @Query('pwd') pwd: string,
    @Body() body: { isActive?: boolean },
  ) {
    this.checkAuth(pwd);
    return this.service.updateActivity(id, body);
  }

  @Get('venues')
  async getVenues(
    @Query('pwd') pwd: string,
    @Query('lowQuality') lowQuality?: string,
  ) {
    this.checkAuth(pwd);
    return this.service.getVenues(lowQuality === 'true');
  }

  @Get('users')
  async getUsers(@Query('pwd') pwd: string) {
    this.checkAuth(pwd);
    return this.service.getUsers();
  }
}
