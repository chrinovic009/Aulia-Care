import { Body, Controller, Get, Param, Post, Put, Query, Request, UseGuards } from '@nestjs/common';
import { IsDateString, IsObject, IsOptional, IsString, MaxLength } from 'class-validator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { NursingService } from './nursing.service';

class RecordActDto {
  @IsString() @MaxLength(40) service: string;
  @IsString() @MaxLength(60) actCode: string;
  @IsOptional() @IsString() @MaxLength(60) patientId?: string;
  @IsOptional() @IsString() @MaxLength(60) subjectUserId?: string;
  @IsOptional() @IsDateString() performedAt?: string;
  /** Validated field by field against the nursing catalogue. */
  @IsObject() values: Record<string, string | number | boolean | string[]>;
}

class AssignmentDto {
  @IsOptional() @IsString() @MaxLength(40) primaryService?: string | null;
  @IsOptional() @IsString() @MaxLength(40) reinforcementService?: string | null;
  @IsOptional() @IsDateString() reinforcementUntil?: string | null;
  @IsOptional() @IsString() @MaxLength(40) supervisedService?: string | null;
}

type Authed = { user?: { userId?: string } };

const CLINICAL_READERS = ['NURSE', 'ADMIN', 'SUPER_ADMIN', 'PHYSICIAN', 'SURGEON', 'ANESTHESIOLOGIST', 'MIDWIFE', 'MEDICAL_DIRECTOR'] as const;

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('nursing')
export class NursingController {
  constructor(private readonly nursing: NursingService) {}

  @Get('catalogue')
  @Roles(...CLINICAL_READERS)
  catalogue() {
    return this.nursing.catalogue();
  }

  @Get('me')
  @Roles('NURSE')
  workspace(@Request() req: Authed) {
    return this.nursing.workspace(req.user);
  }

  @Get('patients')
  @Roles('NURSE')
  patients(@Query('search') search: string | undefined, @Request() req: Authed) {
    return this.nursing.patients(search, req.user);
  }

  @Get('team')
  @Roles('NURSE', 'ADMIN', 'SUPER_ADMIN')
  team(@Request() req: Authed) {
    return this.nursing.team(req.user);
  }

  @Get('acts')
  @Roles(...CLINICAL_READERS)
  acts(
    @Query('service') service: string | undefined,
    @Query('actCode') actCode: string | undefined,
    @Query('patientId') patientId: string | undefined,
    @Query('limit') limit: string | undefined,
    @Query('before') before: string | undefined,
    @Request() req: Authed,
  ) {
    return this.nursing.acts({ service, actCode, patientId, limit: Number(limit) || undefined, before }, req.user);
  }

  @Post('acts')
  @Roles('NURSE')
  record(@Body() body: RecordActDto, @Request() req: Authed) {
    return this.nursing.record(body, req.user);
  }

  @Get('assignments')
  @Roles('ADMIN', 'SUPER_ADMIN')
  assignments(@Request() req: Authed) {
    return this.nursing.assignments(req.user);
  }

  @Put('assignments/:userId')
  @Roles('ADMIN', 'SUPER_ADMIN')
  assign(@Param('userId') userId: string, @Body() body: AssignmentDto, @Request() req: Authed) {
    return this.nursing.assign(userId, body, req.user);
  }
}
