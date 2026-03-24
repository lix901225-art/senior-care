import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';

@Injectable()
export class VenuesService {
  constructor(private prisma: PrismaService) {}

  async findAll() {
    return this.prisma.activityVenue.findMany({
      orderBy: { name: 'asc' },
      include: {
        _count: {
          select: {
            activities: {
              where: { isActive: true },
            },
          },
        },
      },
    });
  }

  async findOne(id: string) {
    return this.prisma.activityVenue.findUnique({
      where: { id },
      include: {
        activities: {
          where: { isActive: true },
          orderBy: { startTime: 'asc' },
        },
      },
    });
  }
}
