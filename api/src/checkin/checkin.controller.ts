import {
  Controller,
  Post,
  Get,
  Query,
  ParseIntPipe,
  DefaultValuePipe,
} from '@nestjs/common';
import { CheckinService } from './checkin.service.js';

@Controller('checkin')
export class CheckinController {
  constructor(private checkinService: CheckinService) {}

  @Post()
  checkin(@Query('token') token: string) {
    return this.checkinService.checkin(token);
  }

  @Get('leaderboard')
  getLeaderboard(
    @Query('region') region?: string,
    @Query('token') token?: string,
  ) {
    return this.checkinService.getLeaderboard(region, token);
  }

  @Get('history')
  getHistory(
    @Query('token') token: string,
    @Query('days', new DefaultValuePipe(30), ParseIntPipe) days: number,
  ) {
    return this.checkinService.getHistory(token, days);
  }
}
