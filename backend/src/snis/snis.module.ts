import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { SnisController } from './snis.controller';
import { SnisService } from './snis.service';

@Module({ imports: [PrismaModule], controllers: [SnisController], providers: [SnisService] })
export class SnisModule {}
