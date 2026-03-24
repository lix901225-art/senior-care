import { Controller, Post, Query, Body, BadRequestException } from '@nestjs/common';
import { SafetyService } from './safety.service.js';

@Controller('safety')
export class SafetyController {
  constructor(private safetyService: SafetyService) {}

  @Post('alert')
  scheduleAlert(@Query('token') token: string) {
    return this.safetyService.scheduleAlert(token);
  }

  @Post('arrived')
  arrived(@Query('token') token: string) {
    return this.safetyService.arrived(token);
  }

  @Post('sos')
  async sendSos(
    @Query('token') token: string,
    @Body() body: { lat: number; lng: number; venueName?: string },
  ) {
    if (!token) throw new BadRequestException('token is required');
    if (!body.lat || !body.lng) throw new BadRequestException('lat and lng are required');
    return this.safetyService.sendSosAlert(token, body.lat, body.lng, body.venueName);
  }
}
