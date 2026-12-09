import { Module } from '@nestjs/common';
import { CareRoundsModule } from '../care-rounds/care-rounds.module';
import { EarlyWarningModule } from '../early-warning/early-warning.module';
import { PrismaModule } from '../prisma/prisma.module';
import { NursingController } from './nursing.controller';
import { NursingService } from './nursing.service';

/** Nursing services: assignment of each nurse and the gestures proper to each service. */
@Module({
  imports: [PrismaModule, CareRoundsModule, EarlyWarningModule],
  controllers: [NursingController],
  providers: [NursingService],
  exports: [NursingService],
})
export class NursingModule {}
