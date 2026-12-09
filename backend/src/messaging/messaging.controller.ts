import { Body, Controller, Get, Post, Put, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { MessagingService } from './messaging.service';

type Authed = { user?: { userId?: string } };

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('messaging')
export class MessagingController {
  constructor(private readonly messaging: MessagingService) {}

  @Get('settings') @Roles('ADMIN', 'SUPER_ADMIN')
  settings(@Request() req: Authed) { return this.messaging.settings(req.user); }

  @Put('settings') @Roles('ADMIN', 'SUPER_ADMIN')
  save(@Body() body: { enabled?: boolean; channel?: string; reminderHoursBefore?: number; senderName?: string; reminderTemplate?: string }, @Request() req: Authed) { return this.messaging.saveSettings(body ?? {}, req.user); }

  @Post('test') @Roles('ADMIN', 'SUPER_ADMIN')
  test(@Body() body: { to?: string }, @Request() req: Authed) { return this.messaging.testMessage(body?.to, req.user); }

  @Get('outbox') @Roles('ADMIN', 'SUPER_ADMIN')
  outbox(@Request() req: Authed) { return this.messaging.outbox(req.user); }
}
