import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module';
import { OnCallModule } from '../on-call/on-call.module';
import { PrismaModule } from '../prisma/prisma.module';
import { EarlyWarningController } from './early-warning.controller';
import { EarlyWarningService } from './early-warning.service';

@Module({ imports: [PrismaModule, NotificationsModule, OnCallModule], controllers: [EarlyWarningController], providers: [EarlyWarningService], exports: [EarlyWarningService] })
export class EarlyWarningModule {}
