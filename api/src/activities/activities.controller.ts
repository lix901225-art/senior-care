import {
  Controller,
  Get,
  Post,
  Delete,
  Param,
  Query,
  Body,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { ActivitiesService } from './activities.service.js';
import { FilterActivitiesDto } from './dto/filter-activities.dto.js';

@Controller('activities')
export class ActivitiesController {
  constructor(private readonly activitiesService: ActivitiesService) {}

  @Get('categories')
  async getCategories() {
    return this.activitiesService.getCategories();
  }

  @Get('recommended')
  async getRecommended(
    @Query('token') token: string,
    @Query('lat') latStr?: string,
    @Query('lng') lngStr?: string,
    @Query('language') language?: string,
  ) {
    const lat = latStr ? parseFloat(latStr) : undefined;
    const lng = lngStr ? parseFloat(lngStr) : undefined;
    return this.activitiesService.getRecommended(token, lat, lng, language);
  }

  @Get('my-stats')
  async getMyStats(@Query('token') token: string) {
    if (!token) {
      throw new BadRequestException('token is required');
    }
    return this.activitiesService.getMyStats(token);
  }

  @Get('my-activities')
  async getMyActivities(@Query('token') token: string) {
    if (!token) {
      throw new BadRequestException('token is required');
    }
    return this.activitiesService.getMyActivities(token);
  }

  @Get('grouped-by-venue')
  async getGroupedByVenue(
    @Query('lat') latStr?: string,
    @Query('lng') lngStr?: string,
    @Query('date') date?: string,
    @Query('isFree') isFreeStr?: string,
    @Query('radius') radiusStr?: string,
  ) {
    const lat = latStr ? parseFloat(latStr) : undefined;
    const lng = lngStr ? parseFloat(lngStr) : undefined;
    const isFree = isFreeStr === 'true' ? true : isFreeStr === 'false' ? false : undefined;
    const radius = radiusStr ? parseFloat(radiusStr) : 15;
    return this.activitiesService.getGroupedByVenue(lat, lng, date, isFree, radius);
  }

  @Get()
  async findAll(@Query() filters: FilterActivitiesDto) {
    return this.activitiesService.findAll(filters);
  }

  @Post()
  async createActivity(
    @Query('token') token: string,
    @Body() body: any,
  ) {
    if (!token) {
      throw new BadRequestException('token is required');
    }
    return this.activitiesService.createUserActivity(token, body);
  }

  @Get(':id')
  async findOne(@Param('id') id: string) {
    const activity = await this.activitiesService.findOne(id);
    if (!activity) {
      throw new NotFoundException('Activity not found');
    }
    return activity;
  }

  @Get(':id/transit')
  async getTransit(
    @Param('id') id: string,
    @Query('fromLat') fromLatStr: string,
    @Query('fromLng') fromLngStr: string,
  ) {
    const fromLat = parseFloat(fromLatStr);
    const fromLng = parseFloat(fromLngStr);

    if (isNaN(fromLat) || isNaN(fromLng)) {
      throw new BadRequestException('fromLat and fromLng are required');
    }

    const result = await this.activitiesService.getTransitDirections(id, fromLat, fromLng);
    if (!result) {
      throw new NotFoundException('Activity or venue not found');
    }
    return result;
  }

  @Post(':id/join')
  async join(
    @Param('id') id: string,
    @Query('token') token: string,
  ) {
    if (!token) {
      throw new BadRequestException('token is required');
    }
    return this.activitiesService.joinActivity(id, token);
  }

  @Post(':id/report')
  async report(
    @Param('id') id: string,
    @Body() body: { reason?: 'cancelled' | 'wrong_time' | 'wrong_location' | 'other' },
  ) {
    return this.activitiesService.report(id, body?.reason);
  }

  // ── Registration (报名) ──────────────────────────────────────────────────────

  @Post(':id/register')
  async register(
    @Param('id') id: string,
    @Query('token') token: string,
  ) {
    if (!token) throw new BadRequestException('token is required');
    return this.activitiesService.registerActivity(id, token);
  }

  @Delete(':id/register')
  async unregister(
    @Param('id') id: string,
    @Query('token') token: string,
  ) {
    if (!token) throw new BadRequestException('token is required');
    return this.activitiesService.unregisterActivity(id, token);
  }

  @Get(':id/registrations')
  async getRegistrations(
    @Param('id') id: string,
    @Query('token') token: string,
  ) {
    return this.activitiesService.getRegistrations(id, token);
  }

  // ── Comments (评论) ──────────────────────────────────────────────────────────

  @Post(':id/comments')
  async addComment(
    @Param('id') id: string,
    @Query('token') token: string,
    @Body() body: { content: string },
  ) {
    if (!token) throw new BadRequestException('token is required');
    if (!body?.content) throw new BadRequestException('content is required');
    return this.activitiesService.addComment(id, token, body.content);
  }

  @Get(':id/comments')
  async getComments(@Param('id') id: string) {
    return this.activitiesService.getComments(id);
  }

  // ── Feedback (反馈) ──────────────────────────────────────────────────────────

  @Post(':id/feedback')
  async submitFeedback(
    @Param('id') id: string,
    @Query('token') token: string,
    @Body() body: { mood: 'happy' | 'ok' | 'sad' },
  ) {
    if (!token) throw new BadRequestException('token is required');
    if (!body?.mood) throw new BadRequestException('mood is required');
    return this.activitiesService.submitFeedback(id, token, body.mood);
  }

  // ── Check-in 打卡 ────────────────────────────────────────────────────────────

  @Post(':id/checkin')
  async checkin(
    @Param('id') id: string,
    @Query('token') token: string,
  ) {
    if (!token) throw new BadRequestException('token is required');
    return this.activitiesService.checkIn(id, token);
  }
}
