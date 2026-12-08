import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { ReceptionDeskController } from './reception-desk.controller';
import { ReceptionDeskService } from './reception-desk.service';

@Module({ imports: [PrismaModule], controllers: [ReceptionDeskController], providers: [ReceptionDeskService] })
export class ReceptionDeskModule {}
