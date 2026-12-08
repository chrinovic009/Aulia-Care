import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { PatientSummaryController } from './patient-summary.controller';
import { PatientSummaryService } from './patient-summary.service';

@Module({
  imports: [PrismaModule],
  controllers: [PatientSummaryController],
  providers: [PatientSummaryService],
})
export class PatientSummaryModule {}
