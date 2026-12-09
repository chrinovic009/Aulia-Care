import { Body, Controller, Get, Param, Post, Query, Request, UseGuards } from '@nestjs/common';
import { IsDateString, IsIn, IsInt, IsObject, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { Type } from 'class-transformer';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { AntenatalService } from './antenatal.service';

class OpenCareDto {
  @IsString() @MaxLength(60) patientId: string;
  @IsOptional() @IsDateString() lastMenstrualPeriod?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(2) @Max(43) gestationalWeeks?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(25) gravida?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(25) parity?: number;
}

class CompleteVisitDto {
  /** Validated field by field against the maternity CPN form of the nursing catalogue. */
  @IsObject() values: Record<string, string | number | boolean | string[]>;
}

class CloseCareDto {
  @IsOptional() @IsIn(['DELIVERED', 'CLOSED']) reason?: 'DELIVERED' | 'CLOSED';
}

type Authed = { user?: { userId?: string } };
const STAFF = ['RECEPTIONIST', 'ADMIN', 'SUPER_ADMIN', 'NURSE', 'MIDWIFE', 'PHYSICIAN', 'MEDICAL_DIRECTOR'];

/** Antenatal care (CPN recentrée): opened at the reception, carried out at the maternity. */
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('antenatal')
export class AntenatalController {
  constructor(private readonly antenatal: AntenatalService) {}

  @Get('women')
  @Roles(...STAFF)
  women(@Query('search') search: string | undefined, @Request() req: Authed) {
    return this.antenatal.women(search, req.user);
  }

  @Get('maternity-staffing')
  @Roles(...STAFF)
  staffing(@Request() req: Authed) {
    return this.antenatal.maternityStaffing(req.user);
  }

  @Post('cares')
  @Roles('RECEPTIONIST', 'ADMIN', 'SUPER_ADMIN')
  open(@Body() body: OpenCareDto, @Request() req: Authed) {
    return this.antenatal.open(body, req.user);
  }

  @Get('cares/:id')
  @Roles(...STAFF)
  care(@Param('id') id: string, @Request() req: Authed) {
    return this.antenatal.care(id, req.user);
  }

  @Post('cares/:id/arrival')
  @Roles('RECEPTIONIST', 'ADMIN', 'SUPER_ADMIN')
  arrival(@Param('id') id: string, @Request() req: Authed) {
    return this.antenatal.arrival(id, req.user);
  }

  @Post('cares/:id/close')
  @Roles('NURSE', 'MIDWIFE', 'ADMIN', 'SUPER_ADMIN')
  close(@Param('id') id: string, @Body() body: CloseCareDto, @Request() req: Authed) {
    return this.antenatal.close(id, body.reason, req.user);
  }

  @Get('queue')
  @Roles('NURSE', 'MIDWIFE', 'ADMIN', 'SUPER_ADMIN')
  queue(@Request() req: Authed) {
    return this.antenatal.queue(req.user);
  }

  @Post('visits/:id/complete')
  @Roles('NURSE')
  complete(@Param('id') id: string, @Body() body: CompleteVisitDto, @Request() req: Authed) {
    return this.antenatal.complete(id, body.values, req.user);
  }
}
