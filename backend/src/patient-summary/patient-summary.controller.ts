import { Controller, Get, Param, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { AuditRead } from '../audit/audit-read.decorator';
import { PatientSummaryService } from './patient-summary.service';

type Authed = { user?: { userId?: string } };

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('patient-summary')
export class PatientSummaryController {
  constructor(private readonly summaries: PatientSummaryService) {}

  @Get(':patientId')
  @Roles('PHYSICIAN', 'SURGEON', 'ANESTHESIOLOGIST', 'MIDWIFE', 'NURSE', 'PARAMEDIC', 'DIALYSIS_STAFF', 'MEDICAL_DIRECTOR')
  @AuditRead('Patient', 'patientId')
  summary(@Param('patientId') patientId: string, @Request() req: Authed) {
    return this.summaries.summary(patientId, req.user);
  }
}
