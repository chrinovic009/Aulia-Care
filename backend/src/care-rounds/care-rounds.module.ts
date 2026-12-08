import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module';
import { PrismaModule } from '../prisma/prisma.module';
import { CareRoundsController } from './care-rounds.controller';
import { CareRoundsService } from './care-rounds.service';

/** Recurring rounds of care (care plan, watches, emergency reassessment). */
@Module({
  imports: [PrismaModule, NotificationsModule],
  controllers: [CareRoundsController],
  providers: [CareRoundsService],
  exports: [CareRoundsService],
})
export class CareRoundsModule {}
