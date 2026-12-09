import { Body, Controller, Get, Param, Post, Put, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { MorgueService } from './morgue.service';

type Authed = { user?: { userId?: string } };
const STAFF = ['NURSE', 'ADMIN', 'SUPER_ADMIN', 'RECEPTIONIST', 'MEDICAL_DIRECTOR'] as const;

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('morgue')
export class MorgueController {
  constructor(private readonly morgue: MorgueService) {}

  @Get() @Roles(...STAFF, 'PHYSICIAN', 'CASHIER', 'FINANCE')
  overview(@Request() req: Authed) { return this.morgue.overview(req.user); }

  @Put('policy') @Roles('ADMIN', 'SUPER_ADMIN')
  policy(@Body() body: { dailyRate?: number; freeDays?: number }, @Request() req: Authed) { return this.morgue.setPolicy(body ?? {}, req.user); }

  @Post('stays') @Roles(...STAFF)
  receive(@Body() body: { patientId?: string; compartment?: string; conservation?: string; belongings?: string; notes?: string }, @Request() req: Authed) { return this.morgue.receive(body ?? {}, req.user); }

  @Post('stays/:id/release') @Roles(...STAFF)
  release(@Param('id') id: string, @Body() body: { releasedToName?: string; releasedToRelation?: string; releasedToDocument?: string; funeralHome?: string; notes?: string }, @Request() req: Authed) { return this.morgue.release(id, body ?? {}, req.user); }
}
