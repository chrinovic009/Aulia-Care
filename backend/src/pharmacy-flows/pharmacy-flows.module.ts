import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module';
import { PharmacyModule } from '../pharmacy/pharmacy.module';
import { PrismaModule } from '../prisma/prisma.module';
import { PharmacyFlowsController } from './pharmacy-flows.controller';
import { PharmacyFlowsService } from './pharmacy-flows.service';

@Module({ imports: [PrismaModule, PharmacyModule, NotificationsModule], controllers: [PharmacyFlowsController], providers: [PharmacyFlowsService] })
export class PharmacyFlowsModule {}
