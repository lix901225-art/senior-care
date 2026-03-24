import { Controller, Get, Post, Put, Param, Body } from '@nestjs/common';
import { SessionService } from './session.service.js';
import { CreateSessionDto } from './dto/create-session.dto.js';
import { UpdateSessionDto } from './dto/update-session.dto.js';

@Controller('session')
export class SessionController {
  constructor(private readonly sessionService: SessionService) {}

  @Post()
  async create(@Body() dto: CreateSessionDto) {
    return this.sessionService.create(dto);
  }

  @Get(':token')
  async findByToken(@Param('token') token: string) {
    return this.sessionService.findByToken(token);
  }

  @Put(':token')
  async update(@Param('token') token: string, @Body() dto: UpdateSessionDto) {
    return this.sessionService.update(token, dto);
  }
}
