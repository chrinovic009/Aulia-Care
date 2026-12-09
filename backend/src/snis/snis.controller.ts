import { Body, Controller, Get, Put, Query, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { Mapping } from './snis-rules';
import { SnisService } from './snis.service';

type Authed = { user?: { userId?: string } };
const READERS = ['ADMIN', 'SUPER_ADMIN', 'MEDICAL_DIRECTOR', 'FINANCE'] as const;

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('snis')
export class SnisController {
  constructor(private readonly snis: SnisService) {}

  @Get('report') @Roles(...READERS)
  report(@Query('month') month: string | undefined, @Request() req: Authed) { return this.snis.report(month, req.user); }

  @Get('export') @Roles(...READERS)
  export(@Query('month') month: string | undefined, @Query('format') format: string | undefined, @Request() req: Authed) { return this.snis.exportCsv(month, format, req.user); }

  @Get('settings') @Roles(...READERS)
  settings(@Request() req: Authed) { return this.snis.settings(req.user); }

  @Put('settings') @Roles('ADMIN', 'SUPER_ADMIN', 'MEDICAL_DIRECTOR')
  save(@Body() body: { orgUnit?: string; mapping?: Mapping }, @Request() req: Authed) { return this.snis.saveSettings(body ?? {}, req.user); }
}
