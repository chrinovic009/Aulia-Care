import { Body, Controller, Get, Optional, Param, ParseUUIDPipe, Patch, Post, Query, Request, UseFilters, UseGuards } from '@nestjs/common';
import { CareModulesService } from '../platform/modules/care-modules.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CareWorkflowService } from './care-workflow.service';
import {
  AssignTaskDto,
  CancelTransferDto,
  ChangeEpisodeStatusDto,
  ChangeServiceRequestStatusDto,
  ChangeTaskStatusDto,
  CorrectCareEventDto,
  CreateCareResourceDto,
  CreatePregnancyDto,
  CreateServiceRequestDto,
  DecideTransferDto,
  MergeProvisionalPatientDto,
  OpenEpisodeDto,
  RegisterArrivalDto,
  RegisterNewbornDto,
  RegisterDeliveryDto,
  ScheduleSpecialtySurgeryDto,
  AdmitEmergencyDto,
  AuthorizeClinicalDischargeDto,
  ReportTaskResultDto,
  ValidateProtocolDto,
  RecordCareEventDto,
  SendTransferDto,
  UpdateCareResourceDto,
  UpdateEpisodeDto,
  UpdatePregnancyDto,
  ValidateCareEventDto,
  VersionOnlyDto,
} from './dto/care-workflow.dto';
import { WorkflowRuleExceptionFilter } from './workflow-rule.filter';
import { AuditRead } from '../audit/audit-read.decorator';

type AuthedRequest = { user?: { userId?: string; id?: string; role?: string | null } };

/** Care staff only: access inside a unit is then decided by the person's unit assignment. */
const CARE_STAFF = [
  'NURSE', 'PHYSICIAN', 'SURGEON', 'ANESTHESIOLOGIST', 'MIDWIFE', 'PARAMEDIC', 'DIALYSIS_STAFF',
  'RECEPTIONIST', 'LAB_TECHNICIAN', 'LAB_MANAGER', 'RADIOLOGIST', 'RADIOLOGY_TECHNICIAN', 'PHARMACIST',
] as const;

@UseGuards(JwtAuthGuard, RolesGuard)
@UseFilters(WorkflowRuleExceptionFilter)
@Roles(...CARE_STAFF)
@Controller('care-workflow')
export class CareWorkflowController {
  constructor(private readonly workflow: CareWorkflowService, @Optional() private readonly modules?: CareModulesService) {}

  // Units whose module is not enabled for the establishment are hidden (kept in the database).
  @Get('my-units')
  async myUnits(@Request() req: AuthedRequest) {
    const rows = await this.workflow.myUnits(req.user);
    return this.modules ? this.modules.visibleUnits(req.user?.userId, rows, (row) => row.careUnit.kind) : rows;
  }

  @Get('units')
  async units(@Request() req: AuthedRequest) {
    const rows = await this.workflow.clinicUnits(req.user);
    return this.modules ? this.modules.visibleUnits(req.user?.userId, rows, (row) => row.kind) : rows;
  }

  @Get('units/:unitId/protocols')
  unitProtocols(@Param('unitId', ParseUUIDPipe) unitId: string, @Request() req: AuthedRequest) {
    return this.workflow.unitProtocols(unitId, req.user);
  }

  @Post('units/:unitId/protocols/validate')
  validateProtocol(@Param('unitId', ParseUUIDPipe) unitId: string, @Body() dto: ValidateProtocolDto, @Request() req: AuthedRequest) {
    return this.workflow.validateProtocol(unitId, dto, req.user);
  }

  @Get('catalogue/imaging')
  imagingCatalogue(@Request() req: AuthedRequest) {
    return this.workflow.imagingCatalogue(req.user);
  }

  @Get('catalogue/laboratory')
  laboratoryCatalogue(@Request() req: AuthedRequest) {
    return this.workflow.laboratoryCatalogue(req.user);
  }

  @Get('patients/search')
  searchPatients(@Query('q') q: string, @Request() req: AuthedRequest) {
    return this.workflow.searchPatients(q, req.user);
  }

  @Get('units/:unitId/history')
  history(@Param('unitId', ParseUUIDPipe) unitId: string, @Query('days') days: string | undefined, @Request() req: AuthedRequest) {
    return this.workflow.unitHistory(unitId, Number(days ?? 7), req.user);
  }

  @Get('units/:unitId/resources')
  resources(@Param('unitId', ParseUUIDPipe) unitId: string, @Request() req: AuthedRequest) {
    return this.workflow.listResources(unitId, req.user);
  }

  @Post('units/:unitId/resources')
  createResource(@Param('unitId', ParseUUIDPipe) unitId: string, @Body() dto: CreateCareResourceDto, @Request() req: AuthedRequest) {
    return this.workflow.createResource(unitId, dto, req.user);
  }

  @Patch('resources/:id')
  updateResource(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateCareResourceDto, @Request() req: AuthedRequest) {
    return this.workflow.updateResource(id, dto, req.user);
  }

  @Get('units/:unitId/pregnancies')
  pregnancies(@Param('unitId', ParseUUIDPipe) unitId: string, @Query('status') status: string | undefined, @Request() req: AuthedRequest) {
    return this.workflow.listPregnancies(unitId, status, req.user);
  }

  @Post('units/:unitId/pregnancies')
  createPregnancy(@Param('unitId', ParseUUIDPipe) unitId: string, @Body() dto: CreatePregnancyDto, @Request() req: AuthedRequest) {
    return this.workflow.createPregnancy(unitId, dto, req.user);
  }

  @Patch('units/:unitId/pregnancies/:id')
  updatePregnancy(@Param('unitId', ParseUUIDPipe) unitId: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdatePregnancyDto, @Request() req: AuthedRequest) {
    return this.workflow.updatePregnancy(unitId, id, dto, req.user);
  }

  @Post('units/:unitId/newborns')
  newborn(@Param('unitId', ParseUUIDPipe) unitId: string, @Body() dto: RegisterNewbornDto, @Request() req: AuthedRequest) {
    return this.workflow.registerNewborn(unitId, dto, req.user);
  }

  @Post('units/:unitId/deliveries')
  delivery(@Param('unitId', ParseUUIDPipe) unitId: string, @Body() dto: RegisterDeliveryDto, @Request() req: AuthedRequest) { return this.workflow.registerDelivery(unitId, dto, req.user); }

  @Post('units/:unitId/surgeries')
  scheduleSurgery(@Param('unitId', ParseUUIDPipe) unitId: string, @Body() dto: ScheduleSpecialtySurgeryDto, @Request() req: AuthedRequest) { return this.workflow.scheduleSurgery(unitId, dto, req.user); }

  @Post('patients/:patientId/clinical-discharge')
  clinicalDischarge(@Param('patientId', ParseUUIDPipe) patientId: string, @Body() dto: AuthorizeClinicalDischargeDto, @Request() req: AuthedRequest) { return this.workflow.authorizeClinicalDischarge(patientId, dto.careUnitId, req.user); }

  @Post('episodes/:id/hospitalization')
  admitEmergency(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AdmitEmergencyDto, @Request() req: AuthedRequest) { return this.workflow.admitFromEmergency(id, dto.version, dto.bedId, dto.reason, req.user); }

  @Get('units/:unitId/admission-beds')
  admissionBeds(@Param('unitId', ParseUUIDPipe) unitId: string, @Request() req: AuthedRequest) { return this.workflow.availableAdmissionBeds(unitId, req.user); }

  @Get('units/:unitId/register')
  register(
    @Param('unitId', ParseUUIDPipe) unitId: string, @Query('from') from: string | undefined, @Query('to') to: string | undefined,
    @Query('types') types: string | undefined, @Query('patientId') patientId: string | undefined, @Request() req: AuthedRequest,
  ) {
    return this.workflow.maternityRegister(unitId, from, to, req.user, types, patientId);
  }

  @Post('units/:unitId/arrivals')
  arrival(@Param('unitId', ParseUUIDPipe) unitId: string, @Body() dto: RegisterArrivalDto, @Request() req: AuthedRequest) {
    return this.workflow.registerArrival(unitId, dto, req.user);
  }

  @Post('patients/:patientId/merge')
  merge(@Param('patientId', ParseUUIDPipe) patientId: string, @Body() dto: MergeProvisionalPatientDto, @Request() req: AuthedRequest) {
    return this.workflow.mergeProvisionalPatient(patientId, dto, req.user);
  }

  @Get('units/:unitId/worklist')
  worklist(@Param('unitId', ParseUUIDPipe) unitId: string, @Request() req: AuthedRequest) {
    return this.workflow.worklist(unitId, req.user);
  }

  /** Where the patient is now: reception → consultation pathway and open care-unit stays, in one answer. */
  @AuditRead('Patient', 'patientId')
  @Get('patients/:patientId/location')
  location(@Param('patientId', ParseUUIDPipe) patientId: string, @Request() req: AuthedRequest) {
    return this.workflow.patientLocation(patientId, req.user);
  }

  @AuditRead('Patient', 'patientId')
  @Get('patients/:patientId/timeline')
  timeline(@Param('patientId', ParseUUIDPipe) patientId: string, @Request() req: AuthedRequest) {
    return this.workflow.patientTimeline(patientId, req.user);
  }

  // ------------------------------------------------------------------ episodes
  @Post('episodes')
  openEpisode(@Body() dto: OpenEpisodeDto, @Request() req: AuthedRequest) {
    return this.workflow.openEpisode(dto, req.user);
  }

  @AuditRead('CareEpisode')
  @Get('episodes/:id')
  episode(@Param('id', ParseUUIDPipe) id: string, @Request() req: AuthedRequest) {
    return this.workflow.episodeDetail(id, req.user);
  }

  @Patch('episodes/:id')
  updateEpisode(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateEpisodeDto, @Request() req: AuthedRequest) {
    return this.workflow.updateEpisode(id, dto, req.user);
  }

  @Post('episodes/:id/status')
  episodeStatus(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ChangeEpisodeStatusDto, @Request() req: AuthedRequest) {
    return this.workflow.changeEpisodeStatus(id, dto, req.user);
  }

  // ------------------------------------------------------------------ requests
  @Post('requests')
  createRequest(@Body() dto: CreateServiceRequestDto, @Request() req: AuthedRequest) {
    return this.workflow.createRequest(dto, req.user);
  }

  @Post('requests/:id/status')
  requestStatus(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ChangeServiceRequestStatusDto, @Request() req: AuthedRequest) {
    return this.workflow.changeRequestStatus(id, dto, req.user);
  }

  // ------------------------------------------------------------------ tasks
  @Post('tasks/:id/status')
  taskStatus(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ChangeTaskStatusDto, @Request() req: AuthedRequest) {
    return this.workflow.changeTaskStatus(id, dto, req.user);
  }

  @Post('tasks/:id/result')
  reportResult(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReportTaskResultDto, @Request() req: AuthedRequest) {
    return this.workflow.reportTaskResult(id, dto, req.user);
  }

  @Post('tasks/:id/assign')
  assignTask(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AssignTaskDto, @Request() req: AuthedRequest) {
    return this.workflow.assignTask(id, dto, req.user);
  }

  // ------------------------------------------------------------------ events
  @Post('events')
  recordEvent(@Body() dto: RecordCareEventDto, @Request() req: AuthedRequest) {
    return this.workflow.recordCareEvent(dto, req.user);
  }

  @Post('events/:id/correct')
  correctEvent(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CorrectCareEventDto, @Request() req: AuthedRequest) {
    return this.workflow.correctCareEvent(id, dto, req.user);
  }

  @Post('events/:id/validate')
  validateEvent(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ValidateCareEventDto, @Request() req: AuthedRequest) {
    return this.workflow.validateCareEvent(id, dto, req.user);
  }

  // ------------------------------------------------------------------ transfers
  @Post('transfers')
  sendTransfer(@Body() dto: SendTransferDto, @Request() req: AuthedRequest) {
    return this.workflow.sendTransfer(dto, req.user);
  }

  @Post('transfers/:id/acknowledge')
  acknowledge(@Param('id', ParseUUIDPipe) id: string, @Body() dto: VersionOnlyDto, @Request() req: AuthedRequest) {
    return this.workflow.acknowledgeTransfer(id, dto, req.user);
  }

  @Post('transfers/:id/decision')
  decide(@Param('id', ParseUUIDPipe) id: string, @Body() dto: DecideTransferDto, @Request() req: AuthedRequest) {
    return this.workflow.decideTransfer(id, dto, req.user);
  }

  @Post('transfers/:id/cancel')
  cancel(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CancelTransferDto, @Request() req: AuthedRequest) {
    return this.workflow.cancelTransfer(id, dto, req.user);
  }
}
