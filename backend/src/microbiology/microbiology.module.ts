import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { MicrobiologyController } from './microbiology.controller';
import { MicrobiologyService } from './microbiology.service';

@Module({ imports: [PrismaModule], controllers: [MicrobiologyController], providers: [MicrobiologyService] })
export class MicrobiologyModule {}
