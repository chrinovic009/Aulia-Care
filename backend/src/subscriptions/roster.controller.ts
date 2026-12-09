import { Body, Controller, Param, Post, Request, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { IsArray, IsOptional, IsString, Matches } from 'class-validator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { SubscriptionRosterService } from './roster.service';

class RosterDto {
  /** Checked field by field by the service (names, policy number, dates). */
  @IsArray() employees: unknown[];
  @IsOptional() @IsString() @Matches(/^\d{4}-(0[1-9]|1[0-2])$/) period?: string;
}

type Authed = { user?: { userId?: string } };

/** The monthly list of a company's covered employees. */
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('RECEPTIONIST', 'ADMIN', 'SUPER_ADMIN')
@Controller('subscriptions/companies/:id/roster')
export class SubscriptionRosterController {
  constructor(private readonly roster: SubscriptionRosterService) {}

  @Post('extract')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 15 * 1024 * 1024 } }))
  extract(@Param('id') id: string, @UploadedFile() file: { buffer?: Buffer; mimetype?: string; originalname?: string } | undefined, @Request() req: Authed) {
    return this.roster.extract(id, file, req.user);
  }

  @Post('preview')
  preview(@Param('id') id: string, @Body() body: RosterDto, @Request() req: Authed) {
    return this.roster.preview(id, body.employees, req.user);
  }

  @Post('apply')
  apply(@Param('id') id: string, @Body() body: RosterDto, @Request() req: Authed) {
    return this.roster.apply(id, body.employees, body.period, req.user);
  }
}
