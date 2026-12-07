import { Module } from '@nestjs/common';
import { NursingModule } from '../nursing/nursing.module';
import { PrismaModule } from '../prisma/prisma.module';
import { AntenatalController } from './antenatal.controller';
import { AntenatalService } from './antenatal.service';

/** Antenatal care (CPN recentrée): reception → maternity nurses. */
@Module({
  imports: [PrismaModule, NursingModule],
  controllers: [AntenatalController],
  providers: [AntenatalService],
  exports: [AntenatalService],
})
export class AntenatalModule {}
