import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { SubscriptionsController } from './subscriptions.controller';
import { SubscriptionsService } from './subscriptions.service';
import { SubscriptionRosterController } from './roster.controller';
import { SubscriptionRosterService } from './roster.service';

@Module({
  imports: [PrismaModule, NotificationsModule],
  controllers: [SubscriptionsController, SubscriptionRosterController],
  providers: [SubscriptionsService, SubscriptionRosterService],
  exports: [SubscriptionsService],
})
export class SubscriptionsModule {}
