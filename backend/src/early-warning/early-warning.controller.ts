import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { EarlyWarningService } from './early-warning.service';

type Authed = { user?: { userId?: string } };
const CARE = ['NURSE', 'MIDWIFE', 'PHYSICIAN', 'SURGEON', 'ANESTHESIOLOGIST', 'MEDICAL_DIRECTOR', 'ADMIN', 'SUPER_ADMIN'] as const;
const CLINICIANS = ['PHYSICIAN', 'SURGEON', 'ANESTHESIOLOGIST', 'MEDICAL_DIRECTOR', 'MIDWIFE'] as const;

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('early-warning')
export class EarlyWarningController {
  constructor(private readonly ews: EarlyWarningService) {}

  @Get('reference') @Roles(...CARE)
  reference() { return this.ews.reference(); }

  @Get('board') @Roles(...CARE)
  board(@Request() req: Authed) { return this.ews.board(req.user); }

  @Get('patients/:patientId') @Roles(...CARE)
  history(@Param('patientId', ParseUUIDPipe) patientId: string, @Request() req: Authed) { return this.ews.history(patientId, req.user); }

  @Post(':id/acknowledge') @Roles(...CLINICIANS)
  acknowledge(@Param('id', ParseUUIDPipe) id: string, @Body() body: { response?: string }, @Request() req: Authed) { return this.ews.acknowledge(id, body?.response, req.user); }

  @Post('stays/:stayId/scale2') @Roles('PHYSICIAN', 'SURGEON', 'ANESTHESIOLOGIST')
  scale2(@Param('stayId', ParseUUIDPipe) stayId: string, @Body() body: { enabled?: boolean }, @Request() req: Authed) { return this.ews.setScale2(stayId, body?.enabled === true, req.user); }
}
