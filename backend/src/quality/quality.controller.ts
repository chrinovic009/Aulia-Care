import { Body, Controller, Get, Param, Post, Query, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { QualityService } from './quality.service';

type Authed = { user?: { userId?: string } };
const STAFF = ['NURSE', 'MIDWIFE', 'PHYSICIAN', 'SURGEON', 'ANESTHESIOLOGIST', 'DIALYSIS_STAFF', 'LAB_TECHNICIAN', 'LAB_MANAGER', 'RADIOLOGY_TECHNICIAN', 'RADIOLOGIST', 'PHARMACIST', 'MEDICAL_DIRECTOR', 'ADMIN', 'SUPER_ADMIN'] as const;

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('quality')
export class QualityController {
  constructor(private readonly quality: QualityService) {}

  @Get('kinds') @Roles(...STAFF)
  kinds() { return this.quality.kinds(); }

  @Post('records') @Roles(...STAFF)
  record(@Body() body: { kind?: string; patientId?: string; refId?: string; data?: Record<string, unknown>; note?: string }, @Request() req: Authed) { return this.quality.record(body ?? {}, req.user); }

  @Get('records') @Roles(...STAFF)
  list(@Query('kind') kind: string | undefined, @Query('patientId') patientId: string | undefined, @Query('alerts') alerts: string | undefined, @Query('days') days: string | undefined, @Request() req: Authed) { return this.quality.list({ kind, patientId, alerts, days }, req.user); }

  @Post('records/:id/acknowledge') @Roles(...STAFF)
  acknowledge(@Param('id') id: string, @Body() body: { note?: string }, @Request() req: Authed) { return this.quality.acknowledge(id, body?.note, req.user); }

  @Get('summary') @Roles(...STAFF)
  summary(@Query('days') days: string | undefined, @Request() req: Authed) { return this.quality.summary(Number(days) || 30, req.user); }

  @Get('diets') @Roles(...STAFF, 'RECEPTIONIST')
  diets(@Request() req: Authed) { return this.quality.diets(req.user); }

  @Get('sterilization/trace') @Roles(...STAFF)
  trace(@Query('set') set: string, @Request() req: Authed) { return this.quality.traceSet(set ?? '', req.user); }
}
