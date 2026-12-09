import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { PatientSafetyController } from './patient-safety.controller';
import { PatientSafetyService } from './patient-safety.service';

@Module({ imports: [PrismaModule], controllers: [PatientSafetyController], providers: [PatientSafetyService] })
export class PatientSafetyModule {}
