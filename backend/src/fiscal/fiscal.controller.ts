import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { NormalizationInput } from './fiscal-rules';
import { FiscalService } from './fiscal.service';

type Authed = { user?: { userId?: string } };
const DESK = ['CASHIER', 'FINANCE', 'ADMIN', 'SUPER_ADMIN'] as const;

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('fiscal')
export class FiscalController {
  constructor(private readonly fiscal: FiscalService) {}

  @Get('settings') @Roles(...DESK)
  settings(@Request() req: Authed) { return this.fiscal.settings(req.user); }

  @Put('settings') @Roles('FINANCE', 'ADMIN', 'SUPER_ADMIN')
  update(@Body() body: { enabled?: boolean; nif?: string; defNim?: string }, @Request() req: Authed) { return this.fiscal.updateSettings(body ?? {}, req.user); }

  @Get('pending') @Roles(...DESK)
  pending(@Request() req: Authed) { return this.fiscal.pending(req.user); }

  @Get('invoices/:id') @Roles(...DESK)
  forInvoice(@Param('id', ParseUUIDPipe) id: string, @Request() req: Authed) { return this.fiscal.forInvoice(id, req.user); }

  @Post('invoices/:id/normalize') @Roles(...DESK)
  normalize(@Param('id', ParseUUIDPipe) id: string, @Body() body: NormalizationInput, @Request() req: Authed) { return this.fiscal.normalize(id, body ?? {}, req.user); }
}
