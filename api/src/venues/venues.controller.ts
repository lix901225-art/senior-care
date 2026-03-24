import { Controller, Get, Param, NotFoundException } from '@nestjs/common';
import { VenuesService } from './venues.service.js';

@Controller('venues')
export class VenuesController {
  constructor(private readonly venuesService: VenuesService) {}

  @Get()
  async findAll() {
    return this.venuesService.findAll();
  }

  @Get(':id')
  async findOne(@Param('id') id: string) {
    const venue = await this.venuesService.findOne(id);
    if (!venue) {
      throw new NotFoundException('Venue not found');
    }
    return venue;
  }
}
