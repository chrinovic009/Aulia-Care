import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { CareOfferingsController } from './care-offerings.controller';
import { CareOfferingsService } from './care-offerings.service';
import { ConsultationTariffsService } from './consultation-tariffs.service';

/** Services of each unit (tree and prices, run by the unit's responsable) and the consultation prices. */
@Module({
  imports: [PrismaModule],
  controllers: [CareOfferingsController],
  providers: [CareOfferingsService, ConsultationTariffsService],
  exports: [CareOfferingsService],
})
export class CareOfferingsModule {}
