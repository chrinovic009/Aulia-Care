import { Body, Controller, Get, Param, Post, Query, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { ReceptionDeskService } from './reception-desk.service';

type Authed = { user?: { userId?: string } };
const DESK = ['RECEPTIONIST', 'NURSE', 'MIDWIFE', 'ADMIN', 'SUPER_ADMIN'] as const;
const CALLERS = [...DESK, 'CASHIER', 'PHYSICIAN', 'SURGEON', 'LAB_TECHNICIAN', 'LAB_MANAGER', 'RADIOLOGY_TECHNICIAN', 'RADIOLOGIST', 'PHARMACIST'] as const;

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('reception-desk')
export class ReceptionDeskController {
  constructor(private readonly desk: ReceptionDeskService) {}

  @Post('tickets') @Roles(...DESK)
  issue(@Body() body: { service?: string; patientId?: string; priority?: boolean }, @Request() req: Authed) { return this.desk.issue(body ?? {}, req.user); }

  @Get('tickets') @Roles(...CALLERS)
  tickets(@Query('service') service: string | undefined, @Request() req: Authed) { return this.desk.tickets(service, req.user); }

  @Post('tickets/call-next') @Roles(...CALLERS)
  callNext(@Body() body: { service?: string; counter?: string }, @Request() req: Authed) { return this.desk.callNext(body ?? {}, req.user); }

  @Post('tickets/:id/recall') @Roles(...CALLERS)
  recall(@Param('id') id: string, @Request() req: Authed) { return this.desk.recall(id, req.user); }

  @Post('tickets/:id/close') @Roles(...CALLERS)
  close(@Param('id') id: string, @Body() body: { status?: string }, @Request() req: Authed) { return this.desk.close(id, body?.status, req.user); }

  @Get('display') @Roles(...CALLERS)
  display(@Request() req: Authed) { return this.desk.display(req.user); }

  @Get('bracelet/:patientId') @Roles(...DESK)
  bracelet(@Param('patientId') patientId: string, @Request() req: Authed) { return this.desk.bracelet(patientId, req.user); }

  @Get('companions') @Roles(...DESK, 'PHYSICIAN')
  companions(@Query('patientId') patientId: string | undefined, @Request() req: Authed) { return this.desk.companions(patientId, req.user); }

  @Post('companions') @Roles(...DESK)
  addCompanion(@Body() body: { patientId?: string; fullName?: string; relation?: string; phone?: string; idDocument?: string; overnight?: boolean }, @Request() req: Authed) { return this.desk.addCompanion(body ?? {}, req.user); }

  @Post('companions/:id/end') @Roles(...DESK)
  endCompanion(@Param('id') id: string, @Request() req: Authed) { return this.desk.endCompanion(id, req.user); }
}
