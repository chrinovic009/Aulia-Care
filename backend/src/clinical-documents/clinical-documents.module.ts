import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { ClinicalDocumentsController } from './clinical-documents.controller';
import { ClinicalDocumentsService } from './clinical-documents.service';

@Module({ imports: [PrismaModule], controllers: [ClinicalDocumentsController], providers: [ClinicalDocumentsService] })
export class ClinicalDocumentsModule {}
