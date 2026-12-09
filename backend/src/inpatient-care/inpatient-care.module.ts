import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { InpatientCareController } from './inpatient-care.controller';
import { InpatientCareService } from './inpatient-care.service';

@Module({ imports: [PrismaModule], controllers: [InpatientCareController], providers: [InpatientCareService], exports: [InpatientCareService] })
export class InpatientCareModule {}
