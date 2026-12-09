import { Body, Controller, Get, Param, Post, Put, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { OperationsService } from './operations.service';

type Authed = { user?: { userId?: string } };
type Arg<K extends keyof OperationsService, I extends number> = OperationsService[K] extends (...args: infer A) => unknown ? A[I] : never;
const MANAGERS = ['ADMIN', 'SUPER_ADMIN', 'MEDICAL_DIRECTOR'] as const;
const STAFF = [...MANAGERS, 'NURSE', 'MIDWIFE', 'PHYSICIAN', 'SURGEON', 'ANESTHESIOLOGIST', 'LAB_TECHNICIAN', 'LAB_MANAGER', 'RADIOLOGY_TECHNICIAN', 'RADIOLOGIST', 'DIALYSIS_STAFF', 'PHARMACIST', 'PARAMEDIC', 'RECEPTIONIST', 'CASHIER'] as const;
const CREW = ['PARAMEDIC', 'NURSE', 'PHYSICIAN'] as const;

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('operations')
export class OperationsController {
  constructor(private readonly operations: OperationsService) {}

  @Get('equipment') @Roles(...STAFF)
  equipment(@Request() req: Authed) { return this.operations.equipment(req.user); }

  @Post('equipment') @Roles(...MANAGERS)
  addEquipment(@Body() body: Arg<'addEquipment', 0>, @Request() req: Authed) { return this.operations.addEquipment(body ?? {}, req.user); }

  @Post('equipment/:id/tickets') @Roles(...STAFF)
  report(@Param('id') id: string, @Body() body: Arg<'report', 1>, @Request() req: Authed) { return this.operations.report(id, body ?? {}, req.user); }

  @Post('tickets/:id/close') @Roles(...MANAGERS)
  closeTicket(@Param('id') id: string, @Body() body: Arg<'closeTicket', 1>, @Request() req: Authed) { return this.operations.closeTicket(id, body ?? {}, req.user); }

  @Get('blood-bank') @Roles('LAB_MANAGER', 'LAB_TECHNICIAN', 'NURSE', 'MIDWIFE', 'PHYSICIAN', 'SURGEON', 'ANESTHESIOLOGIST', 'MEDICAL_DIRECTOR')
  bloodBank(@Request() req: Authed) { return this.operations.bloodBank(req.user); }

  @Post('blood-bank') @Roles('LAB_MANAGER', 'LAB_TECHNICIAN')
  receiveBag(@Body() body: Arg<'receiveBag', 0>, @Request() req: Authed) { return this.operations.receiveBag(body ?? {}, req.user); }

  @Post('blood-bank/:id') @Roles('LAB_MANAGER', 'LAB_TECHNICIAN')
  updateBag(@Param('id') id: string, @Body() body: Arg<'updateBag', 1>, @Request() req: Authed) { return this.operations.updateBag(id, body ?? {}, req.user); }

  @Get('ambulance/tariff') @Roles(...CREW, ...MANAGERS, 'CASHIER', 'FINANCE')
  tariff(@Request() req: Authed) { return this.operations.tariff(req.user); }

  @Put('ambulance/tariff') @Roles('ADMIN', 'SUPER_ADMIN')
  setTariff(@Body() body: Arg<'setTariff', 0>, @Request() req: Authed) { return this.operations.setTariff(body ?? {}, req.user); }

  @Get('ambulance/missions') @Roles(...CREW, ...MANAGERS, 'CASHIER', 'FINANCE')
  missions(@Request() req: Authed) { return this.operations.missions(req.user); }

  @Post('ambulance/:episodeId/positions') @Roles(...CREW)
  addPosition(@Param('episodeId') id: string, @Body() body: Arg<'addPosition', 1>, @Request() req: Authed) { return this.operations.addPosition(id, body ?? {}, req.user); }

  @Get('ambulance/:episodeId/track') @Roles(...CREW, ...MANAGERS, 'CASHIER', 'FINANCE')
  track(@Param('episodeId') id: string, @Request() req: Authed) { return this.operations.track(id, req.user); }

  @Post('ambulance/:episodeId/bill') @Roles(...CREW, 'CASHIER', ...MANAGERS)
  bill(@Param('episodeId') id: string, @Body() body: Arg<'billMission', 1>, @Request() req: Authed) { return this.operations.billMission(id, body ?? {}, req.user); }

  @Get('inventories') @Roles('PHARMACIST', ...MANAGERS)
  inventories(@Request() req: Authed) { return this.operations.inventories(req.user); }

  @Post('inventories') @Roles('PHARMACIST')
  startInventory(@Body() body: { note?: string }, @Request() req: Authed) { return this.operations.startInventory(body?.note, req.user); }

  @Get('inventories/:id') @Roles('PHARMACIST', ...MANAGERS)
  inventory(@Param('id') id: string, @Request() req: Authed) { return this.operations.inventory(id, req.user); }

  @Post('inventories/:id/lines/:lineId') @Roles('PHARMACIST')
  countLine(@Param('id') id: string, @Param('lineId') lineId: string, @Body() body: { counted?: number }, @Request() req: Authed) { return this.operations.countLine(id, lineId, body?.counted, req.user); }

  @Post('inventories/:id/validate') @Roles('PHARMACIST', ...MANAGERS)
  validate(@Param('id') id: string, @Request() req: Authed) { return this.operations.validateInventory(id, req.user); }
}
