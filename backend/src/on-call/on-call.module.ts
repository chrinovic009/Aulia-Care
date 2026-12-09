import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { OnCallController } from './on-call.controller';
import { OnCallService } from './on-call.service';

@Module({ imports: [PrismaModule], controllers: [OnCallController], providers: [OnCallService], exports: [OnCallService] })
export class OnCallModule {}
