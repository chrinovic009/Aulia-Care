import { Body, Controller, Get, Param, Post, Query, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { PatientSafetyService } from './patient-safety.service';

type Authed = { user?: { userId?: string } };
type Arg<K extends keyof PatientSafetyService, I extends number> = PatientSafetyService[K] extends (...args: infer A) => unknown ? A[I] : never;
const STAFF = ['MEDICAL_DIRECTOR', 'SUPER_ADMIN', 'ADMIN', 'RECEPTIONIST', 'NURSE', 'PHYSICIAN', 'LAB_TECHNICIAN', 'LAB_MANAGER', 'RADIOLOGIST', 'RADIOLOGY_TECHNICIAN', 'SURGEON', 'ANESTHESIOLOGIST', 'PHARMACIST', 'CASHIER', 'FINANCE', 'PARAMEDIC', 'DIALYSIS_STAFF', 'MIDWIFE'] as const;
const QUALITY = ['MEDICAL_DIRECTOR', 'ADMIN', 'SUPER_ADMIN'] as const;

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('patient-safety')
export class PatientSafetyController {
  constructor(private readonly safety: PatientSafetyService) {}

  @Get('reference') @Roles(...STAFF)
  reference() { return this.safety.reference(); }

  @Post('events') @Roles(...STAFF)
  declare(@Body() body: Arg<'declare', 0>, @Request() req: Authed) { return this.safety.declare(body ?? {}, req.user); }

  @Get('events') @Roles(...STAFF)
  events(@Query('status') status: string | undefined, @Request() req: Authed) { return this.safety.events({ status }, req.user); }

  @Post('events/:id/analysis') @Roles(...QUALITY)
  analyse(@Param('id') id: string, @Body() body: Arg<'analyse', 1>, @Request() req: Authed) { return this.safety.analyse(id, body ?? {}, req.user); }

  @Post('events/:id/actions') @Roles(...QUALITY)
  addAction(@Param('id') id: string, @Body() body: Arg<'addAction', 1>, @Request() req: Authed) { return this.safety.addAction(id, body ?? {}, req.user); }

  @Post('actions/:id/done') @Roles(...QUALITY)
  done(@Param('id') id: string, @Body() body: { evidence?: string }, @Request() req: Authed) { return this.safety.completeAction(id, body?.evidence, req.user); }

  @Post('events/:id/close') @Roles(...QUALITY)
  close(@Param('id') id: string, @Body() body: { note?: string }, @Request() req: Authed) { return this.safety.close(id, body?.note, req.user); }

  @Post('complaints') @Roles(...STAFF)
  receive(@Body() body: Arg<'receiveComplaint', 0>, @Request() req: Authed) { return this.safety.receiveComplaint(body ?? {}, req.user); }

  @Get('complaints') @Roles(...STAFF)
  complaints(@Request() req: Authed) { return this.safety.complaints(req.user); }

  @Post('complaints/:id/acknowledge') @Roles(...QUALITY)
  acknowledge(@Param('id') id: string, @Request() req: Authed) { return this.safety.acknowledgeComplaint(id, req.user); }

  @Post('complaints/:id/answer') @Roles(...QUALITY)
  answer(@Param('id') id: string, @Body() body: Arg<'answerComplaint', 1>, @Request() req: Authed) { return this.safety.answerComplaint(id, body ?? {}, req.user); }

  @Post('surveys') @Roles(...STAFF)
  survey(@Body() body: Arg<'survey', 0>, @Request() req: Authed) { return this.safety.survey(body ?? {}, req.user); }

  @Get('dashboard') @Roles(...QUALITY)
  dashboard(@Query('days') days: string | undefined, @Request() req: Authed) { return this.safety.dashboard(Number(days) || 90, req.user); }
}
