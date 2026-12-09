import { Body, Controller, Get, Param, Post, Query, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { MicrobiologyService } from './microbiology.service';

type Authed = { user?: { userId?: string } };
type Arg<K extends keyof MicrobiologyService, I extends number> = MicrobiologyService[K] extends (...args: infer A) => unknown ? A[I] : never;
const LAB = ['LAB_TECHNICIAN', 'LAB_MANAGER'] as const;
const READERS = [...LAB, 'PHYSICIAN', 'SURGEON', 'MEDICAL_DIRECTOR', 'PHARMACIST'] as const;

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('microbiology')
export class MicrobiologyController {
  constructor(private readonly micro: MicrobiologyService) {}

  @Get('reference') @Roles(...READERS)
  reference() { return this.micro.reference(); }

  @Get('bench') @Roles(...READERS)
  bench(@Request() req: Authed) { return this.micro.bench(req.user); }

  @Post('cultures') @Roles(...LAB)
  start(@Body() body: Arg<'start', 0>, @Request() req: Authed) { return this.micro.start(body ?? {}, req.user); }

  @Post('cultures/:id/read') @Roles(...LAB)
  read(@Param('id') id: string, @Body() body: Arg<'read', 1>, @Request() req: Authed) { return this.micro.read(id, body ?? {}, req.user); }

  @Post('cultures/:id/isolates') @Roles(...LAB)
  isolate(@Param('id') id: string, @Body() body: Arg<'addIsolate', 1>, @Request() req: Authed) { return this.micro.addIsolate(id, body ?? {}, req.user); }

  @Post('cultures/:id/validate') @Roles('LAB_MANAGER')
  validate(@Param('id') id: string, @Body() body: { conclusion?: string }, @Request() req: Authed) { return this.micro.validate(id, body?.conclusion, req.user); }

  @Get('statistics') @Roles(...READERS)
  statistics(@Query('days') days: string | undefined, @Request() req: Authed) { return this.micro.statistics(Number(days) || 365, req.user); }
}
