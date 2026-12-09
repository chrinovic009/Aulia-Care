import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { PharmacyFlowsService } from './pharmacy-flows.service';

type Authed = { user?: { userId?: string } };
type Arg<K extends keyof PharmacyFlowsService, I extends number> = PharmacyFlowsService[K] extends (...args: infer A) => unknown ? A[I] : never;
const WARD = ['NURSE', 'MIDWIFE', 'PHYSICIAN', 'SURGEON', 'ANESTHESIOLOGIST', 'DIALYSIS_STAFF'] as const;
const OVERSIGHT = ['PHARMACIST', 'MEDICAL_DIRECTOR', 'ADMIN', 'SUPER_ADMIN'] as const;

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('pharmacy-flows')
export class PharmacyFlowsController {
  constructor(private readonly flows: PharmacyFlowsService) {}

  @Get('reference') @Roles(...WARD, ...OVERSIGHT)
  reference() { return this.flows.reference(); }

  @Get('units') @Roles(...WARD, ...OVERSIGHT)
  units(@Request() req: Authed) { return this.flows.units(req.user); }

  @Get('medications') @Roles(...WARD, ...OVERSIGHT)
  medications(@Query('search') search: string | undefined, @Request() req: Authed) { return this.flows.medications(search, req.user); }

  @Get('wards/:unitId/stock') @Roles(...WARD, ...OVERSIGHT)
  wardStock(@Param('unitId', ParseUUIDPipe) unitId: string, @Request() req: Authed) { return this.flows.wardStock(unitId, req.user); }

  @Put('wards/dotation') @Roles('PHARMACIST', 'MEDICAL_DIRECTOR', 'ADMIN', 'PHYSICIAN')
  setDotation(@Body() body: Arg<'setDotation', 0>, @Request() req: Authed) { return this.flows.setDotation(body ?? {}, req.user); }

  @Post('wards/consume') @Roles(...WARD)
  consume(@Body() body: Arg<'consume', 0>, @Request() req: Authed) { return this.flows.consume(body ?? {}, req.user); }

  @Get('requisitions') @Roles(...WARD, ...OVERSIGHT)
  requisitions(@Query('status') status: string | undefined, @Query('serviceUnitId') serviceUnitId: string | undefined, @Request() req: Authed) { return this.flows.requisitions({ status, serviceUnitId }, req.user); }

  @Post('requisitions') @Roles(...WARD)
  request(@Body() body: Arg<'requestRequisition', 0>, @Request() req: Authed) { return this.flows.requestRequisition(body ?? {}, req.user); }

  @Post('requisitions/:id/serve') @Roles('PHARMACIST')
  serve(@Param('id', ParseUUIDPipe) id: string, @Body() body: Arg<'serveRequisition', 1>, @Request() req: Authed) { return this.flows.serveRequisition(id, body ?? {}, req.user); }

  @Post('requisitions/:id/receive') @Roles(...WARD)
  receive(@Param('id', ParseUUIDPipe) id: string, @Body() body: { note?: string }, @Request() req: Authed) { return this.flows.receiveRequisition(id, body?.note, req.user); }

  @Get('returns') @Roles(...OVERSIGHT)
  returns(@Request() req: Authed) { return this.flows.returns(req.user); }

  @Get('returns/dispenses') @Roles('PHARMACIST')
  returnable(@Query('q') q: string | undefined, @Request() req: Authed) { return this.flows.returnableDispenses(q, req.user); }

  @Post('returns/dispense') @Roles('PHARMACIST')
  returnFromDispense(@Body() body: Arg<'returnFromDispense', 0>, @Request() req: Authed) { return this.flows.returnFromDispense(body ?? {}, req.user); }

  @Post('returns/ward') @Roles('PHARMACIST')
  returnFromWard(@Body() body: Arg<'returnFromWard', 0>, @Request() req: Authed) { return this.flows.returnFromWard(body ?? {}, req.user); }

  @Get('pharmacovigilance') @Roles(...WARD, ...OVERSIGHT)
  reactions(@Request() req: Authed) { return this.flows.reactions(req.user); }

  @Post('pharmacovigilance') @Roles(...WARD, 'PHARMACIST', 'MEDICAL_DIRECTOR')
  declare(@Body() body: Arg<'declareReaction', 0>, @Request() req: Authed) { return this.flows.declareReaction(body ?? {}, req.user); }

  @Post('pharmacovigilance/:id/assess') @Roles('PHARMACIST', 'MEDICAL_DIRECTOR', 'PHYSICIAN')
  assess(@Param('id', ParseUUIDPipe) id: string, @Body() body: Arg<'assessReaction', 1>, @Request() req: Authed) { return this.flows.assessReaction(id, body ?? {}, req.user); }

  @Post('pharmacovigilance/:id/transmit') @Roles('PHARMACIST')
  transmit(@Param('id', ParseUUIDPipe) id: string, @Body() body: { reference?: string }, @Request() req: Authed) { return this.flows.transmitReaction(id, body?.reference, req.user); }
}
