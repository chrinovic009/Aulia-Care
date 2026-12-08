import { Body, Controller, Get, Param, Patch, Post, Query, Request, UseGuards } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsBoolean, IsDateString, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CareRoundsService } from './care-rounds.service';

class StayScheduleDto {
  @IsString() @MaxLength(120) title: string;
  @IsOptional() @IsString() @MaxLength(1000) instructions?: string;
  @Type(() => Number) @IsInt() @Min(15) @Max(1440) intervalMinutes: number;
  @IsOptional() @IsDateString() startsAt?: string;
  @IsOptional() @IsDateString() endsAt?: string;
}

class WatchDto {
  @IsString() @MaxLength(60) patientId: string;
  @IsString() @MaxLength(40) service: string;
  @IsString() @MaxLength(40) actCode: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(15) @Max(1440) intervalMinutes?: number;
}

class RecordDto {
  @IsDateString() dueAt: string;
  @IsIn(['DONE', 'PROBLEM', 'MISSED']) status: 'DONE' | 'PROBLEM' | 'MISSED';
  @IsOptional() @IsString() @MaxLength(2000) note?: string;
  @IsOptional() @IsBoolean() escalate?: boolean;
}

class StopDto {
  @IsOptional() @IsString() @MaxLength(300) reason?: string;
}

type Authed = { user?: { userId?: string } };

/** Recurring rounds: care plan of a stay, nurses' watches, and their attestation. */
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('care-rounds')
export class CareRoundsController {
  constructor(private readonly rounds: CareRoundsService) {}

  @Get('stays/:id')
  @Roles('PHYSICIAN', 'SURGEON', 'ANESTHESIOLOGIST', 'MEDICAL_DIRECTOR', 'NURSE', 'MIDWIFE', 'ADMIN', 'RECEPTIONIST')
  stayPlan(@Param('id') id: string, @Request() req: Authed) {
    return this.rounds.stayPlan(id, req.user);
  }

  @Post('stays/:id')
  @Roles('PHYSICIAN', 'SURGEON', 'ANESTHESIOLOGIST', 'MEDICAL_DIRECTOR')
  createForStay(@Param('id') id: string, @Body() body: StayScheduleDto, @Request() req: Authed) {
    return this.rounds.createForStay(id, body, req.user);
  }

  @Post('watches')
  @Roles('NURSE', 'MIDWIFE')
  startWatch(@Body() body: WatchDto, @Request() req: Authed) {
    return this.rounds.startWatch(body, req.user);
  }

  @Get('watches')
  @Roles('NURSE', 'MIDWIFE', 'ADMIN')
  watches(@Query('service') service: string, @Request() req: Authed) {
    return this.rounds.watches(service, req.user);
  }

  @Get('me')
  @Roles('NURSE', 'MIDWIFE')
  mine(@Request() req: Authed) {
    return this.rounds.myServiceRounds(req.user);
  }

  @Post(':id/records')
  @Roles('NURSE', 'MIDWIFE')
  record(@Param('id') id: string, @Body() body: RecordDto, @Request() req: Authed) {
    return this.rounds.record(id, body, req.user);
  }

  @Patch(':id/stop')
  @Roles('PHYSICIAN', 'SURGEON', 'ANESTHESIOLOGIST', 'MEDICAL_DIRECTOR', 'NURSE', 'MIDWIFE', 'ADMIN')
  stop(@Param('id') id: string, @Body() body: StopDto, @Request() req: Authed) {
    return this.rounds.stop(id, body.reason, req.user);
  }
}
