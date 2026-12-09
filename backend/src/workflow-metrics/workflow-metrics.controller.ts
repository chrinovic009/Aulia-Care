import { Body, Controller, Get, Post, Query, Request, UseGuards } from '@nestjs/common';
import { IsIn, IsInt, IsISO8601, IsString, Max, Min } from 'class-validator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { WorkflowMetricsService } from './workflow-metrics.service';

class MeasureDto {
  @IsString() workflow: string;
  @IsIn(['SAVED', 'CANCELLED']) outcome: string;
  @IsInt() @Min(0) @Max(14_400_000) durationMs: number;
  @IsInt() @Min(0) @Max(10_000) clicks: number;
  @IsInt() @Min(0) @Max(10_000) fieldsTyped: number;
  @IsISO8601() startedAt: string;
}

const STAFF = [
  'ADMIN', 'SUPER_ADMIN', 'MEDICAL_DIRECTOR', 'RECEPTIONIST', 'CASHIER', 'FINANCE', 'NURSE', 'PHYSICIAN', 'SURGEON', 'ANESTHESIOLOGIST', 'MIDWIFE',
  'PARAMEDIC', 'DIALYSIS_STAFF', 'LAB_TECHNICIAN', 'LAB_MANAGER', 'RADIOLOGIST', 'RADIOLOGY_TECHNICIAN', 'PHARMACIST',
] as const;
type Authed = { user?: { userId?: string } };

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('workflow-metrics')
export class WorkflowMetricsController {
  constructor(private readonly metrics: WorkflowMetricsService) {}

  @Post()
  @Roles(...STAFF)
  record(@Body() body: MeasureDto, @Request() req: Authed) {
    return this.metrics.record(body, req.user);
  }

  @Get('summary')
  @Roles('ADMIN', 'SUPER_ADMIN', 'MEDICAL_DIRECTOR')
  summary(@Query('weeks') weeks: string | undefined, @Request() req: Authed) {
    return this.metrics.summary(weeks ? Number(weeks) : undefined, req.user);
  }
}
