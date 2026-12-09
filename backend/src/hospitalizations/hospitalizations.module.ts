import { Module } from '@nestjs/common';
import { HospitalizationsService } from './hospitalizations.service';
import { HospitalizationsController } from './hospitalizations.controller';
import { PrismaModule } from '../prisma/prisma.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { NurseSchedulingService } from './nurse-scheduling.service';
import { BedAssignmentService } from './bed-assignment.service';
import { StayBillingService } from './stay-billing.service';
import { CareRoundsModule } from '../care-rounds/care-rounds.module';
import { InpatientCareModule } from '../inpatient-care/inpatient-care.module';

@Module({
  imports: [PrismaModule, NotificationsModule, CareRoundsModule, InpatientCareModule],
  providers: [HospitalizationsService, NurseSchedulingService, BedAssignmentService, StayBillingService],
  exports: [StayBillingService],
  controllers: [HospitalizationsController],
})
export class HospitalizationsModule {}
