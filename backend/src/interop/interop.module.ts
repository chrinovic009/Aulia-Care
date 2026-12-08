import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { InteropController } from './interop.controller';
import { InteropService } from './interop.service';

@Module({ imports: [PrismaModule], controllers: [InteropController], providers: [InteropService] })
export class InteropModule {}
