import { Body, Controller, Get, Param, Post, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { RegistersService } from './registers.service';

type Authed = { user?: { userId?: string } };
type Arg<K extends keyof RegistersService, I extends number> = RegistersService[K] extends (...args: infer A) => unknown ? A[I] : never;
const CARE = ['PHARMACIST', 'ANESTHESIOLOGIST', 'NURSE', 'MIDWIFE', 'PHYSICIAN', 'SURGEON', 'DIALYSIS_STAFF'] as const;
const OVERSIGHT = ['MEDICAL_DIRECTOR', 'ADMIN', 'SUPER_ADMIN'] as const;

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('registers')
export class RegistersController {
  constructor(private readonly registers: RegistersService) {}

  @Get('colleagues') @Roles(...CARE, ...OVERSIGHT, 'LAB_MANAGER', 'LAB_TECHNICIAN')
  colleagues(@Request() req: Authed) { return this.registers.colleagues(req.user); }

  @Get('controlled-drugs') @Roles(...CARE, ...OVERSIGHT)
  drugs(@Request() req: Authed) { return this.registers.drugs(req.user); }

  @Post('controlled-drugs') @Roles('PHARMACIST', ...OVERSIGHT)
  createDrug(@Body() body: Arg<'createDrug', 0>, @Request() req: Authed) { return this.registers.createDrug(body ?? {}, req.user); }

  @Get('controlled-drugs/:id') @Roles(...CARE, ...OVERSIGHT)
  register(@Param('id') id: string, @Request() req: Authed) { return this.registers.register(id, req.user); }

  @Post('controlled-drugs/:id/movements') @Roles(...CARE)
  movement(@Param('id') id: string, @Body() body: Arg<'movement', 1>, @Request() req: Authed) { return this.registers.movement(id, body ?? {}, req.user); }

  @Post('controlled-drug-movements/:id/countersign') @Roles(...CARE)
  countersign(@Param('id') id: string, @Request() req: Authed) { return this.registers.countersign(id, req.user); }

  @Get('transfusions') @Roles(...CARE, 'LAB_MANAGER', 'LAB_TECHNICIAN', 'MEDICAL_DIRECTOR')
  transfusions(@Request() req: Authed) { return this.registers.transfusions(req.user); }

  @Post('transfusions') @Roles(...CARE)
  start(@Body() body: Arg<'startTransfusion', 0>, @Request() req: Authed) { return this.registers.startTransfusion(body ?? {}, req.user); }

  @Post('transfusions/:id/confirm') @Roles(...CARE)
  confirm(@Param('id') id: string, @Request() req: Authed) { return this.registers.confirmCheck(id, req.user); }

  @Post('transfusions/:id/end') @Roles(...CARE)
  end(@Param('id') id: string, @Body() body: Arg<'endTransfusion', 1>, @Request() req: Authed) { return this.registers.endTransfusion(id, body ?? {}, req.user); }
}
