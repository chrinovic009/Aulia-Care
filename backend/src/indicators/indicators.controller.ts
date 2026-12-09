import { Controller, Get, Query, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { IndicatorsService } from './indicators.service';

type Authed = { user?: { userId?: string } };
const DIRECTION = ['ADMIN', 'SUPER_ADMIN', 'MEDICAL_DIRECTOR', 'FINANCE'] as const;

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('indicators')
export class IndicatorsController {
  constructor(private readonly indicators: IndicatorsService) {}

  @Get('beds') @Roles(...DIRECTION, 'NURSE', 'MIDWIFE', 'PHYSICIAN', 'SURGEON', 'RECEPTIONIST')
  beds(@Request() req: Authed) { return this.indicators.bedBoard(req.user); }

  @Get() @Roles(...DIRECTION)
  get(@Query('from') from: string | undefined, @Query('to') to: string | undefined, @Request() req: Authed) { return this.indicators.indicators({ from, to }, req.user); }
}
