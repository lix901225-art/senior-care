import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { CreateSessionDto } from './dto/create-session.dto.js';
import { UpdateSessionDto } from './dto/update-session.dto.js';
import { Region } from '@prisma/client';

@Injectable()
export class SessionService {
  constructor(private prisma: PrismaService) {}

  async create(dto: CreateSessionDto) {
    const data: any = {};

    if (dto.homeAddress) data.homeAddress = dto.homeAddress;
    if (dto.homeLatitude !== undefined) data.homeLatitude = dto.homeLatitude;
    if (dto.homeLongitude !== undefined) data.homeLongitude = dto.homeLongitude;
    if (dto.homeRegion) data.homeRegion = dto.homeRegion as Region;
    if (dto.language) data.language = dto.language;

    return this.prisma.userSession.create({ data });
  }

  async findByToken(token: string) {
    const session = await this.prisma.userSession.findUnique({
      where: { sessionToken: token },
    });
    if (!session) {
      throw new NotFoundException('Session not found');
    }
    return session;
  }

  async update(token: string, dto: UpdateSessionDto) {
    const session = await this.prisma.userSession.findUnique({
      where: { sessionToken: token },
    });
    if (!session) {
      throw new NotFoundException('Session not found');
    }

    const data: any = {};

    if (dto.homeAddress !== undefined) data.homeAddress = dto.homeAddress;
    if (dto.homeLatitude !== undefined) data.homeLatitude = dto.homeLatitude;
    if (dto.homeLongitude !== undefined) data.homeLongitude = dto.homeLongitude;
    if (dto.homeRegion !== undefined) data.homeRegion = dto.homeRegion as Region;
    if (dto.language !== undefined) data.language = dto.language;
    if (dto.maxWalkMinutes !== undefined) data.maxWalkMinutes = dto.maxWalkMinutes;
    if (dto.needsWheelchair !== undefined) data.needsWheelchair = dto.needsWheelchair;
    if (dto.preferredRegions !== undefined) {
      data.preferredRegions = dto.preferredRegions as Region[];
    }

    return this.prisma.userSession.update({
      where: { sessionToken: token },
      data,
    });
  }
}
