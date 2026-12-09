import { Body, Controller, Get, Param, Patch, Post, Query, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { OnCallService } from './on-call.service';

type Authed = { user?: { userId?: string } };
type Arg<K extends keyof OnCallService, I extends number> = OnCallService[K] extends (...args: infer A) => unknown ? A[I] : never;
const STAFF = ['MEDICAL_DIRECTOR', 'SUPER_ADMIN', 'ADMIN', 'RECEPTIONIST', 'NURSE', 'PHYSICIAN', 'LAB_TECHNICIAN', 'LAB_MANAGER', 'RADIOLOGIST', 'RADIOLOGY_TECHNICIAN', 'SURGEON', 'ANESTHESIOLOGIST', 'PHARMACIST', 'CASHIER', 'FINANCE', 'PARAMEDIC', 'DIALYSIS_STAFF', 'MIDWIFE'] as const;
// The service rechecks the medical director grant: a physician holding it plans the roster.
const PLANNERS = ['MEDICAL_DIRECTOR', 'ADMIN', 'SUPER_ADMIN', 'PHYSICIAN'] as const;

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('on-call')
export class OnCallController {
  constructor(private readonly onCall: OnCallService) {}

  @Get('reference') @Roles(...STAFF)
  reference() { return this.onCall.reference(); }

  @Get('now') @Roles(...STAFF)
  now(@Request() req: Authed) { return this.onCall.now(req.user); }

  @Get('lines') @Roles(...STAFF)
  lines(@Request() req: Authed) { return this.onCall.lines(req.user); }

  @Post('lines') @Roles(...PLANNERS)
  createLine(@Body() body: Arg<'createLine', 0>, @Request() req: Authed) { return this.onCall.createLine(body ?? {}, req.user); }

  @Patch('lines/:id') @Roles(...PLANNERS)
  setActive(@Param('id') id: string, @Body() body: { active?: boolean }, @Request() req: Authed) { return this.onCall.setLineActive(id, body?.active !== false, req.user); }

  @Get('lines/:id/candidates') @Roles(...PLANNERS)
  candidates(@Param('id') id: string, @Request() req: Authed) { return this.onCall.candidates(id, req.user); }

  @Get('planning') @Roles(...STAFF)
  planning(@Query('from') from: string | undefined, @Query('to') to: string | undefined, @Request() req: Authed) { return this.onCall.planning({ from, to }, req.user); }

  @Get('gaps') @Roles(...STAFF)
  gaps(@Query('days') days: string | undefined, @Request() req: Authed) { return this.onCall.gaps(Number(days) || 7, req.user); }

  @Post('shifts') @Roles(...PLANNERS)
  createShift(@Body() body: Arg<'createShift', 0>, @Request() req: Authed) { return this.onCall.createShift(body ?? {}, req.user); }

  @Post('shifts/:id/cancel') @Roles(...PLANNERS)
  cancelShift(@Param('id') id: string, @Body() body: { reason?: string }, @Request() req: Authed) { return this.onCall.cancelShift(id, body?.reason, req.user); }
}
