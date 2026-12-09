import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { BillingModule } from '../billing/billing.module';
import { CashController } from './cash.controller';
import { CashService } from './cash.service';

@Module({
  imports: [PrismaModule, BillingModule],
  controllers: [CashController],
  providers: [CashService],
})
export class CashModule {}
