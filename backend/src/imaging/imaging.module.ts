import { Module } from '@nestjs/common';
import { ImagingService } from './imaging.service';
import { ImagingController } from './imaging.controller';
import { PrismaModule } from '../prisma/prisma.module';
import { ImagingPreviewService } from './imaging-preview.service';
import { ImagingTeamService } from './imaging-team.service';

@Module({
  imports: [PrismaModule],
  controllers: [ImagingController],
  providers: [ImagingService, ImagingPreviewService, ImagingTeamService],
})
export class ImagingModule {}
