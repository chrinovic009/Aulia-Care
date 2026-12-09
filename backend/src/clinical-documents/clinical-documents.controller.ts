import { Body, Controller, Get, Param, Post, Query, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { ClinicalDocumentsService } from './clinical-documents.service';

type Authed = { user?: { userId?: string } };
const READERS = ['PHYSICIAN', 'SURGEON', 'ANESTHESIOLOGIST', 'MIDWIFE', 'NURSE', 'MEDICAL_DIRECTOR', 'RECEPTIONIST', 'ADMIN', 'SUPER_ADMIN'] as const;
const AUTHORS = ['PHYSICIAN', 'SURGEON', 'ANESTHESIOLOGIST', 'MIDWIFE', 'MEDICAL_DIRECTOR'] as const;

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('medical-documents')
export class ClinicalDocumentsController {
  constructor(private readonly documents: ClinicalDocumentsService) {}

  @Get('kinds') @Roles(...READERS)
  kinds() { return this.documents.kinds(); }

  @Get() @Roles(...READERS)
  list(@Query('patientId') patientId: string | undefined, @Query('kind') kind: string | undefined, @Request() req: Authed) { return this.documents.list({ patientId, kind }, req.user); }

  @Get('prefill') @Roles(...AUTHORS)
  prefill(@Query('kind') kind: string, @Query('patientId') patientId: string, @Query('hospitalizationId') hospitalizationId: string | undefined, @Request() req: Authed) { return this.documents.prefill(kind, patientId, hospitalizationId, req.user); }

  @Get(':id') @Roles(...READERS)
  get(@Param('id') id: string, @Request() req: Authed) { return this.documents.get(id, req.user); }

  @Post() @Roles(...AUTHORS)
  create(@Body() body: { kind?: string; patientId?: string; content?: Record<string, unknown> }, @Request() req: Authed) { return this.documents.create(body ?? {}, req.user); }

  @Post(':id/cancel') @Roles(...AUTHORS)
  cancel(@Param('id') id: string, @Body() body: { reason?: string }, @Request() req: Authed) { return this.documents.cancel(id, body?.reason, req.user); }
}
