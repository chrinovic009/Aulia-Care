import { Body, Controller, Get, Param, Post, Query, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { InsuranceService } from './insurance.service';

type Authed = { user?: { userId?: string } };
const FINANCE = ['FINANCE', 'ADMIN', 'SUPER_ADMIN'] as const;

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('insurance-claims')
export class InsuranceController {
  constructor(private readonly insurance: InsuranceService) {}

  @Get('insurers') @Roles(...FINANCE)
  insurers(@Request() req: Authed) { return this.insurance.insurers(req.user); }

  @Get() @Roles(...FINANCE)
  list(@Query('status') status: string | undefined, @Query('insuranceId') insuranceId: string | undefined, @Request() req: Authed) { return this.insurance.list({ status, insuranceId }, req.user); }

  @Post('generate') @Roles(...FINANCE)
  generate(@Query('from') from: string | undefined, @Query('to') to: string | undefined, @Request() req: Authed) { return this.insurance.generate({ from, to }, req.user); }

  @Post('submit') @Roles(...FINANCE)
  submit(@Body() body: { ids?: string[] }, @Request() req: Authed) { return this.insurance.submit(body?.ids, req.user); }

  @Post(':id/decision') @Roles(...FINANCE)
  decide(@Param('id') id: string, @Body() body: { amountApproved?: number; rejectionReason?: string }, @Request() req: Authed) { return this.insurance.decide(id, body ?? {}, req.user); }

  @Post(':id/paid') @Roles(...FINANCE)
  paid(@Param('id') id: string, @Body() body: { method?: string; reference?: string }, @Request() req: Authed) { return this.insurance.markPaid(id, body ?? {}, req.user); }

  @Get('bordereau/:insuranceId') @Roles(...FINANCE)
  bordereau(@Param('insuranceId') insuranceId: string, @Query('month') month: string | undefined, @Request() req: Authed) { return this.insurance.bordereau(insuranceId, month, req.user); }
}
