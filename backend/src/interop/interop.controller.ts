import { Body, Controller, Get, Post, Query, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { InteropService } from './interop.service';

type Authed = { user?: { userId?: string } };

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('interop')
export class InteropController {
  constructor(private readonly interop: InteropService) {}

  @Get('imaging-worklist') @Roles('RADIOLOGY_TECHNICIAN', 'RADIOLOGIST', 'ADMIN', 'SUPER_ADMIN')
  worklist(@Query('modality') modality: string | undefined, @Query('format') format: string | undefined, @Request() req: Authed) { return this.interop.worklist({ modality, format }, req.user); }

  @Post('lab-results/hl7') @Roles('LAB_TECHNICIAN', 'LAB_MANAGER')
  importOru(@Body() body: { message?: string }, @Request() req: Authed) { return this.interop.importOru(body?.message, req.user); }
}
