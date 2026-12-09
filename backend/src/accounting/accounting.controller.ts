import { Controller, Get, Post, Query, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { AccountingService } from './accounting.service';

type Authed = { user?: { userId?: string } };
const FINANCE = ['FINANCE', 'ADMIN', 'SUPER_ADMIN'] as const;

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('accounting')
export class AccountingController {
  constructor(private readonly accounting: AccountingService) {}

  @Get('chart') @Roles(...FINANCE, 'MEDICAL_DIRECTOR')
  chart() { return this.accounting.chart(); }

  @Post('generate') @Roles(...FINANCE)
  generate(@Query('from') from: string | undefined, @Query('to') to: string | undefined, @Request() req: Authed) { return this.accounting.generate({ from, to }, req.user); }

  @Get('ledger') @Roles(...FINANCE, 'MEDICAL_DIRECTOR')
  ledger(@Query('account') account: string | undefined, @Query('from') from: string | undefined, @Query('to') to: string | undefined, @Query('drafts') drafts: string | undefined, @Request() req: Authed) { return this.accounting.ledger({ account, from, to, drafts }, req.user); }

  @Get('balance') @Roles(...FINANCE, 'MEDICAL_DIRECTOR')
  balance(@Query('from') from: string | undefined, @Query('to') to: string | undefined, @Query('drafts') drafts: string | undefined, @Request() req: Authed) { return this.accounting.balance({ from, to, drafts }, req.user); }
}
