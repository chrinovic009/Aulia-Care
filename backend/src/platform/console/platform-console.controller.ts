import { Body, Controller, Delete, Get, Headers, Param, Patch, Post, Put, Query, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { Public } from '../../auth/public.decorator';
import { ConsoleCommerceService } from './console-commerce.service';
import { ConsoleInsightService } from './console-insight.service';
import { ConsoleOperationsService, type HeartbeatInput } from './console-operations.service';
import { ConsoleOrganisationService } from './console-organisation.service';
import { ConsoleTrustService, DEFAULT_RETENTION } from './console-trust.service';

type Authed = { user?: { userId?: string } };
type Body_ = Record<string, unknown>;

/** Owner console (DEV account). Every service re-checks the DEV account server-side. */
@UseGuards(JwtAuthGuard)
@Controller('platform/console')
export class PlatformConsoleController {
  constructor(
    private readonly insight: ConsoleInsightService,
    private readonly organisation: ConsoleOrganisationService,
    private readonly commerce: ConsoleCommerceService,
    private readonly operations: ConsoleOperationsService,
    private readonly trust: ConsoleTrustService,
  ) {}

  @Get('overview') overview(@Request() req: Authed) { return this.insight.overview(req.user?.userId); }

  // Establishments
  @Get('clinics/:clinicId') clinicRecord(@Request() req: Authed, @Param('clinicId') clinicId: string) { return this.organisation.clinicRecord(req.user?.userId, clinicId); }

  // Hospital groups
  @Get('groups') groups(@Request() req: Authed) { return this.organisation.groups(req.user?.userId); }
  @Post('groups') createGroup(@Request() req: Authed, @Body() body: Body_) { return this.organisation.createGroup(req.user?.userId, body as never); }
  @Patch('groups/:groupId') updateGroup(@Request() req: Authed, @Param('groupId') groupId: string, @Body() body: Body_) { return this.organisation.updateGroup(req.user?.userId, groupId, body as never); }
  @Post('groups/:groupId/members') addMember(@Request() req: Authed, @Param('groupId') groupId: string, @Body() body: Body_) { return this.organisation.addMember(req.user?.userId, groupId, body as never); }
  @Delete('groups/:groupId/members/:clinicId') removeMember(@Request() req: Authed, @Param('groupId') groupId: string, @Param('clinicId') clinicId: string) { return this.organisation.removeMember(req.user?.userId, groupId, clinicId); }

  // General managers and administrators
  @Get('administrators') administrators(@Request() req: Authed) { return this.organisation.administrators(req.user?.userId); }
  @Post('directors') assignDirector(@Request() req: Authed, @Body() body: Body_) { return this.organisation.assignDirector(req.user?.userId, body as never); }
  @Delete('directors/:assignmentId') revokeDirector(@Request() req: Authed, @Param('assignmentId') assignmentId: string) { return this.organisation.revokeDirector(req.user?.userId, assignmentId); }
  @Patch('accounts/:userId/status') accountStatus(@Request() req: Authed, @Param('userId') userId: string, @Body() body: Body_) { return this.organisation.setAccountStatus(req.user?.userId, userId, body as never); }
  @Get('accounts/:userId/history') accountHistory(@Request() req: Authed, @Param('userId') userId: string) { return this.organisation.accountHistory(req.user?.userId, userId); }

  // Offers and licences
  @Get('plans') plans(@Request() req: Authed) { return this.commerce.plans(req.user?.userId); }
  @Post('plans') createPlan(@Request() req: Authed, @Body() body: Body_) { return this.commerce.savePlan(req.user?.userId, body as never); }
  @Patch('plans/:planId') updatePlan(@Request() req: Authed, @Param('planId') planId: string, @Body() body: Body_) { return this.commerce.savePlan(req.user?.userId, body as never, planId); }
  @Delete('plans/:planId') deletePlan(@Request() req: Authed, @Param('planId') planId: string) { return this.commerce.deletePlan(req.user?.userId, planId); }
  @Get('licences') licences(@Request() req: Authed) { return this.commerce.licences(req.user?.userId); }
  @Post('licences') assignLicence(@Request() req: Authed, @Body() body: Body_) { return this.commerce.assignLicence(req.user?.userId, body as never); }
  @Post('licences/:licenceId/renew') renewLicence(@Request() req: Authed, @Param('licenceId') licenceId: string) { return this.commerce.renewLicence(req.user?.userId, licenceId); }
  @Patch('licences/:licenceId/status') licenceStatus(@Request() req: Authed, @Param('licenceId') licenceId: string, @Body() body: Body_) { return this.commerce.setLicenceStatus(req.user?.userId, licenceId, body as never); }
  @Get('billing-rules') billingRules(@Request() req: Authed) { return this.commerce.billingRules(req.user?.userId); }

  // Invoicing and payments
  @Get('invoices') invoices(@Request() req: Authed) { return this.commerce.invoices(req.user?.userId); }
  @Get('finance') finance(@Request() req: Authed) { return this.commerce.financeSummary(req.user?.userId); }
  @Post('invoices') createInvoice(@Request() req: Authed, @Body() body: Body_) { return this.commerce.createInvoice(req.user?.userId, body as never); }
  @Post('invoices/:invoiceId/cancel') cancelInvoice(@Request() req: Authed, @Param('invoiceId') invoiceId: string, @Body() body: { reason?: string }) { return this.commerce.cancelInvoice(req.user?.userId, invoiceId, body?.reason); }
  @Post('invoices/:invoiceId/payments') recordPayment(@Request() req: Authed, @Param('invoiceId') invoiceId: string, @Body() body: Body_) { return this.commerce.recordPayment(req.user?.userId, invoiceId, body as never); }

  // Infrastructure, versions and updates
  @Get('installations') installations(@Request() req: Authed) { return this.operations.installations(req.user?.userId); }
  @Post('installations') registerInstallation(@Request() req: Authed, @Body() body: Body_) { return this.operations.registerInstallation(req.user?.userId, body as never); }
  @Get('releases') releases(@Request() req: Authed) { return this.operations.releases(req.user?.userId); }
  @Post('releases') createRelease(@Request() req: Authed, @Body() body: Body_) { return this.operations.createRelease(req.user?.userId, body as never); }
  @Post('releases/:releaseId/rollout') rollout(@Request() req: Authed, @Param('releaseId') releaseId: string, @Body() body: Body_) { return this.operations.rollout(req.user?.userId, releaseId, body as never); }
  @Post('releases/:releaseId/rollback') rollback(@Request() req: Authed, @Param('releaseId') releaseId: string, @Body() body: { reason?: string }) { return this.operations.rollback(req.user?.userId, releaseId, body?.reason); }
  @Patch('deployments/:deploymentId') reportDeployment(@Request() req: Authed, @Param('deploymentId') deploymentId: string, @Body() body: Body_) { return this.operations.reportDeployment(req.user?.userId, deploymentId, body as never); }

  // Security and compliance
  @Get('security') security(@Request() req: Authed) { return this.trust.security(req.user?.userId); }
  @Post('security/events') securityEvent(@Request() req: Authed, @Body() body: Body_) { return this.trust.recordSecurityEvent(req.user?.userId, body as never); }
  @Post('security/events/:eventId/resolve') resolveEvent(@Request() req: Authed, @Param('eventId') eventId: string, @Body() body: { note?: string }) { return this.trust.resolveSecurityEvent(req.user?.userId, eventId, body?.note); }
  @Post('security/isolation-check') isolationCheck(@Request() req: Authed) { return this.trust.isolationCheck(req.user?.userId); }
  @Put('security/retention') retention(@Request() req: Authed, @Body() body: Partial<typeof DEFAULT_RETENTION>) { return this.trust.saveRetention(req.user?.userId, body ?? {}); }
  @Post('security/medical-access') medicalAccess(@Request() req: Authed, @Body() body: Body_) { return this.trust.requestMedicalAccess(req.user?.userId, body as never); }

  // Support
  @Get('tickets') tickets(@Request() req: Authed) { return this.trust.tickets(req.user?.userId); }
  @Post('tickets') createTicket(@Request() req: Authed, @Body() body: Body_) { return this.trust.createTicket(req.user?.userId, body as never); }
  @Patch('tickets/:ticketId') updateTicket(@Request() req: Authed, @Param('ticketId') ticketId: string, @Body() body: Body_) { return this.trust.updateTicket(req.user?.userId, ticketId, body as never); }

  // Audit journal
  @Get('journal') journal(@Request() req: Authed, @Query() query: { action?: string; clinicId?: string; limit?: string }) { return this.trust.journal(req.user?.userId, query ?? {}); }

  // ANIMA
  @Get('anima/report') animaReport(@Request() req: Authed) { return this.insight.animaReport(req.user?.userId); }
  @Post('anima/ask') animaAsk(@Request() req: Authed, @Body() body: { question?: string }) { return this.insight.animaAsk(req.user?.userId, body?.question); }
}

/** Heartbeats of installations, authenticated by their own key (no user session). */
@Controller('platform/installations')
export class PlatformInstallationsController {
  constructor(private readonly operations: ConsoleOperationsService) {}

  @Public()
  @Post('heartbeat')
  heartbeat(@Headers('x-aulia-installation-key') key: string | undefined, @Body() body: HeartbeatInput) {
    return this.operations.heartbeat(key, body ?? {});
  }
}

/** Establishment side: its Super Admin authorises or refuses an exceptional access to medical content. */
@UseGuards(JwtAuthGuard)
@Controller('platform/medical-access')
export class MedicalAccessController {
  constructor(private readonly trust: ConsoleTrustService) {}

  @Get() pending(@Request() req: Authed) { return this.trust.pendingMedicalAccess(req.user?.userId); }
  @Post(':requestId/decision') decide(@Request() req: Authed, @Param('requestId') requestId: string, @Body() body: { approve?: boolean; note?: string }) { return this.trust.decideMedicalAccess(req.user?.userId, requestId, body ?? {}); }
}
