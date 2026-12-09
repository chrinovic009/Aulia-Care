import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { InpatientCareService } from './inpatient-care.service';
import { NoteInput } from './inpatient-rules';

type Authed = { user?: { userId?: string } };
const READERS = ['PHYSICIAN', 'SURGEON', 'ANESTHESIOLOGIST', 'MIDWIFE', 'MEDICAL_DIRECTOR', 'NURSE'] as const;
const AUTHORS = ['PHYSICIAN', 'SURGEON', 'ANESTHESIOLOGIST', 'MIDWIFE', 'MEDICAL_DIRECTOR'] as const;

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('inpatient-care')
export class InpatientCareController {
  constructor(private readonly inpatient: InpatientCareService) {}

  @Get('reference') @Roles(...READERS)
  reference() { return this.inpatient.reference(); }

  @Get('visits-due') @Roles(...READERS)
  visitsDue(@Request() req: Authed) { return this.inpatient.visitsDue(req.user); }

  @Get('stays/:id/notes') @Roles(...READERS)
  notes(@Param('id', ParseUUIDPipe) id: string, @Request() req: Authed) { return this.inpatient.notes(id, req.user); }

  @Post('stays/:id/notes') @Roles(...AUTHORS)
  write(@Param('id', ParseUUIDPipe) id: string, @Body() body: NoteInput, @Request() req: Authed) { return this.inpatient.write(id, body ?? {}, req.user); }

  @Get('stays/:id/discharge-readiness') @Roles(...READERS)
  readiness(@Param('id', ParseUUIDPipe) id: string, @Request() req: Authed) { return this.inpatient.readiness(id, req.user); }
}
