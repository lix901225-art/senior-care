import { Controller, Post, Get, Body, Query } from '@nestjs/common';
import { FamilyService } from './family.service.js';

@Controller('family')
export class FamilyController {
  constructor(private familyService: FamilyService) {}

  @Post('generate-code')
  generateCode(@Query('token') token: string) {
    return this.familyService.generateCode(token);
  }

  @Post('bind')
  bind(
    @Body()
    body: {
      code: string;
      familyPhone: string;
      familyName?: string;
      relationship?: string;
    },
  ) {
    return this.familyService.bind(body);
  }

  @Get('senior')
  getSenior(@Query('phone') phone: string) {
    return this.familyService.getSenior(phone);
  }

  @Post('message')
  sendMessage(
    @Body()
    body: {
      seniorId: string;
      familyPhone: string;
      message: string;
    },
  ) {
    return this.familyService.sendMessage(body);
  }

  @Get('messages')
  getMessages(
    @Query('seniorId') seniorId: string,
    @Query('token') token: string,
    @Query('limit') limit?: string,
  ) {
    return this.familyService.getMessages(
      seniorId,
      token,
      limit ? parseInt(limit, 10) : 20,
    );
  }
}
