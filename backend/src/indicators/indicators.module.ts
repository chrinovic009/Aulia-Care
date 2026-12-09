import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { IndicatorsController } from './indicators.controller';
import { IndicatorsService } from './indicators.service';

@Module({ imports: [PrismaModule], controllers: [IndicatorsController], providers: [IndicatorsService] })
export class IndicatorsModule {}
