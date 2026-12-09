import { Body, Controller, Get, Param, Post, Query, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CashService } from './cash.service';

type Authed = { user?: { userId?: string } };

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('cash')
export class CashController {
  constructor(private readonly cash: CashService) {}

  @Get('rate') @Roles('CASHIER', 'FINANCE', 'ADMIN', 'SUPER_ADMIN', 'RECEPTIONIST')
  rate(@Request() req: Authed) { return this.cash.rate(req.user); }

  @Post('rate') @Roles('FINANCE', 'ADMIN', 'SUPER_ADMIN')
  setRate(@Body() body: { usdToCdf: number }, @Request() req: Authed) { return this.cash.setRate(Number(body?.usdToCdf), req.user); }

  @Get('session') @Roles('CASHIER', 'FINANCE', 'ADMIN')
  mySession(@Request() req: Authed) { return this.cash.mySession(req.user); }

  @Post('session/open') @Roles('CASHIER', 'FINANCE', 'ADMIN')
  open(@Body() body: { openingCdf?: number; openingUsd?: number }, @Request() req: Authed) { return this.cash.open(body ?? {}, req.user); }

  @Post('session/:id/close') @Roles('CASHIER', 'FINANCE', 'ADMIN')
  close(@Param('id') id: string, @Body() body: { countedCdf?: number; countedUsd?: number; note?: string }, @Request() req: Authed) { return this.cash.close(id, body ?? {}, req.user); }

  @Post('session/:id/hand-over') @Roles('FINANCE', 'ADMIN', 'SUPER_ADMIN')
  handOver(@Param('id') id: string, @Request() req: Authed) { return this.cash.handOver(id, req.user); }

  @Get('sessions') @Roles('FINANCE', 'ADMIN', 'SUPER_ADMIN')
  sessions(@Query('days') days: string | undefined, @Request() req: Authed) { return this.cash.sessions(days ? Number(days) : undefined, req.user); }

  @Get('deposits') @Roles('CASHIER', 'FINANCE', 'ADMIN', 'SUPER_ADMIN', 'RECEPTIONIST')
  deposits(@Query('patientId') patientId: string | undefined, @Request() req: Authed) { return this.cash.deposits(patientId, req.user); }

  @Post('deposits') @Roles('CASHIER', 'FINANCE', 'ADMIN')
  receive(@Body() body: { patientId?: string; hospitalizationId?: string; currency?: string; paidAmount?: number; method?: string; note?: string }, @Request() req: Authed) { return this.cash.receiveDeposit(body ?? {}, req.user); }

  @Post('deposits/:id/apply') @Roles('CASHIER', 'FINANCE', 'ADMIN')
  apply(@Param('id') id: string, @Body() body: { invoiceId: string }, @Request() req: Authed) { return this.cash.applyDeposit(id, body?.invoiceId, req.user); }

  @Post('deposits/:id/refund') @Roles('CASHIER', 'FINANCE', 'ADMIN')
  refund(@Param('id') id: string, @Request() req: Authed) { return this.cash.refundDeposit(id, req.user); }

  @Get('receivables') @Roles('CASHIER', 'FINANCE', 'ADMIN', 'SUPER_ADMIN')
  receivables(@Request() req: Authed) { return this.cash.receivables(req.user); }
}
