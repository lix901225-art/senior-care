import { Module } from '@nestjs/common';
import { PrismaModule } from './prisma/prisma.module.js';
import { ActivitiesModule } from './activities/activities.module.js';
import { VenuesModule } from './venues/venues.module.js';
import { SessionModule } from './session/session.module.js';
import { AuthModule } from './auth/auth.module.js';
import { CheckinModule } from './checkin/checkin.module.js';
import { TranslateModule } from './translate/translate.module.js';
import { ChatModule } from './chat/chat.module.js';
import { FamilyModule } from './family/family.module.js';
import { SafetyModule } from './safety/safety.module.js';
import { AdminModule } from './admin/admin.module.js';
import { UsersModule } from './users/users.module.js';
import { MomentsModule } from './moments/moments.module.js';
import { GroupsModule } from './groups/groups.module.js';
import { AppController } from './app.controller.js';

@Module({
  imports: [
    PrismaModule,
    ActivitiesModule,
    VenuesModule,
    SessionModule,
    AuthModule,
    CheckinModule,
    TranslateModule,
    ChatModule,
    FamilyModule,
    SafetyModule,
    AdminModule,
    UsersModule,
    MomentsModule,
    GroupsModule,
  ],
  controllers: [AppController],
})
export class AppModule {}
