import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { MorgueController } from './morgue.controller';
import { MorgueService } from './morgue.service';

@Module({ imports: [PrismaModule], controllers: [MorgueController], providers: [MorgueService] })
export class MorgueModule {}
