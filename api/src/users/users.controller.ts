import {
  Controller,
  Get,
  Post,
  Delete,
  Param,
  Query,
  BadRequestException,
} from '@nestjs/common';
import { UsersService } from './users.service.js';

@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get('me/following')
  async getMyFollowing(@Query('token') token: string) {
    if (!token) throw new BadRequestException('token is required');
    return this.usersService.getFollowing(token);
  }

  @Get('me/following/activities')
  async getFollowingActivities(@Query('token') token: string) {
    if (!token) throw new BadRequestException('token is required');
    return this.usersService.getFollowingActivities(token);
  }

  @Get(':id/profile')
  async getProfile(
    @Param('id') id: string,
    @Query('token') token?: string,
  ) {
    return this.usersService.getUserProfile(id, token);
  }

  @Post(':id/follow')
  async follow(
    @Param('id') id: string,
    @Query('token') token: string,
  ) {
    if (!token) throw new BadRequestException('token is required');
    return this.usersService.followUser(token, id);
  }

  @Delete(':id/follow')
  async unfollow(
    @Param('id') id: string,
    @Query('token') token: string,
  ) {
    if (!token) throw new BadRequestException('token is required');
    return this.usersService.unfollowUser(token, id);
  }
}
