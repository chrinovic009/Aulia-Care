import { BadRequestException, Injectable } from '@nestjs/common';
import { RoleSlug, UserStatus } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { ConsoleAccessService } from './console-access.service';
import { ConsoleCommerceService } from './console-commerce.service';
import { ConsoleTrustService } from './console-trust.service';
import { animaAnswer, animaFindings, animaPriorities, type AnimaSnapshot } from './anima-strategy';
import { compareVersions, DAY_MS, effectiveLicenceStatus, installationHealth, suspensionDue, ticketOverdue } from './console-rules';

/** General view and ANIMA, both built from metadata and aggregates only. */
@Injectable()
export class ConsoleInsightService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: ConsoleAccessService,
    private readonly commerce: ConsoleCommerceService,
    private readonly trust: ConsoleTrustService,
  ) {}

  /**
   * The snapshot handed to ANIMA. Each query selects technical fields only;
   * nothing here reads a clinical table.
   */
  private async snapshot(actorId: string | undefined): Promise<AnimaSnapshot> {
    const now = new Date();
    const week = new Date(now.getTime() - 7 * DAY_MS);
    const fortnight = new Date(now.getTime() - 14 * DAY_MS);
    const [clinics, installations, licences, invoices, deployments, tickets, securityEvents, releases, logins] = await Promise.all([
      this.prisma.clinic.findMany({ where: { deletedAt: null }, select: { id: true, name: true, status: true } }),
      this.prisma.platformInstallation.findMany({ select: { clinicId: true, name: true, lastHeartbeatAt: true, lastBackupAt: true, lastBackupOk: true, diskPercent: true, errorCount24h: true, version: true } }),
      this.prisma.platformLicence.findMany({ where: { status: { in: ['ACTIVE', 'TRIAL'] } }, select: { clinicId: true, status: true, endsAt: true, trialEndsAt: true, autoRenew: true, plan: { select: { name: true, graceDays: true } } } }),
      this.commerce.invoices(actorId),
      this.prisma.platformDeployment.findMany({ where: { status: { in: ['FAILED', 'IN_PROGRESS', 'SUCCEEDED'] }, updatedAt: { gte: week } }, select: { clinicId: true, status: true, errorCount: true, release: { select: { version: true } } } }),
      this.prisma.platformSupportTicket.findMany({ where: { status: { notIn: ['RESOLVED', 'CLOSED'] } }, select: { clinicId: true, priority: true, status: true, createdAt: true } }),
      this.prisma.platformSecurityEvent.findMany({ where: { status: 'OPEN' }, select: { clinicId: true, severity: true, kind: true } }),
      this.prisma.platformRelease.findMany({ where: { status: 'STABLE' }, select: { version: true } }),
      this.prisma.loginAttempt.findMany({ where: { occurredAt: { gte: fortnight }, result: 'SUCCESS' }, select: { occurredAt: true, user: { select: { clinicId: true } } } }).catch(() => []),
    ]);
    const unpaidByClinic = new Map<string, { clinicId: string; remaining: number; daysLate: number; currency: string }>();
    for (const invoice of invoices) {
      if (invoice.remaining <= 0 || invoice.status === 'CANCELLED') continue;
      const row = unpaidByClinic.get(invoice.clinicId) ?? { clinicId: invoice.clinicId, remaining: 0, daysLate: 0, currency: invoice.currency };
      row.remaining = Math.round((row.remaining + invoice.remaining) * 100) / 100;
      row.daysLate = Math.max(row.daysLate, suspensionDue([{ dueAt: invoice.dueAt, remaining: invoice.remaining }], 0, now).daysLate);
      unpaidByClinic.set(invoice.clinicId, row);
    }
    const loginCounts = new Map<string, { clinicId: string; current: number; previous: number }>();
    for (const login of logins) {
      const clinicId = login.user?.clinicId;
      if (!clinicId) continue;
      const row = loginCounts.get(clinicId) ?? { clinicId, current: 0, previous: 0 };
      if (login.occurredAt >= week) row.current += 1; else row.previous += 1;
      loginCounts.set(clinicId, row);
    }
    return {
      now,
      clinics,
      installations,
      licences: licences.map((licence) => ({ clinicId: licence.clinicId, status: effectiveLicenceStatus(licence, now), endsAt: licence.endsAt, autoRenew: licence.autoRenew, planName: licence.plan.name })),
      unpaid: [...unpaidByClinic.values()],
      deployments: deployments.map((row) => ({ clinicId: row.clinicId, status: row.status, errorCount: row.errorCount, version: row.release.version })),
      tickets: tickets.map((ticket) => ({ clinicId: ticket.clinicId, priority: ticket.priority, status: ticket.status, overdue: ticketOverdue(ticket, now) })),
      securityEvents,
      logins: [...loginCounts.values()],
      latestVersion: releases.map((row) => row.version).sort(compareVersions).pop() ?? null,
    };
  }

  async overview(actorId: string | undefined) {
    await this.access.requireDev(actorId);
    const now = new Date();
    const [snapshot, groups, users, superAdmins, directors, finance, licences, journal] = await Promise.all([
      this.snapshot(actorId),
      this.prisma.hospitalGroup.count({ where: { status: 'ACTIVE' } }),
      this.prisma.user.count({ where: { deletedAt: null, primaryRole: { notIn: [RoleSlug.PATIENT, RoleSlug.DEV] } } }),
      this.prisma.user.count({ where: { deletedAt: null, status: UserStatus.ACTIVE, primaryRole: RoleSlug.SUPER_ADMIN } }),
      this.prisma.directorAssignment.findMany({ where: { revokedAt: null }, select: { userId: true }, distinct: ['userId'] }),
      this.commerce.financeSummary(actorId),
      this.prisma.platformLicence.findMany({ where: { status: { in: ['ACTIVE', 'TRIAL'] } }, include: { clinic: { select: { name: true } }, plan: { select: { name: true } } } }),
      this.trust.journal(actorId, { limit: '10' }),
    ]);
    const findings = animaFindings(snapshot);
    const trialClinics = new Set(licences.filter((licence) => effectiveLicenceStatus(licence, now) === 'TRIAL').map((licence) => licence.clinicId));
    const health = { ONLINE: 0, DEGRADED: 0, OFFLINE: 0, NEVER_SEEN: 0 };
    for (const installation of snapshot.installations) health[installationHealth(installation.lastHeartbeatAt, now)] += 1;
    return {
      establishments: {
        total: snapshot.clinics.length,
        active: snapshot.clinics.filter((clinic) => clinic.status === 'ACTIVE').length,
        suspended: snapshot.clinics.filter((clinic) => clinic.status !== 'ACTIVE').length,
        trial: trialClinics.size,
      },
      groups,
      users,
      activeSuperAdmins: superAdmins,
      activeDirectors: directors.length,
      revenue: finance.byCurrency,
      expiring: licences
        .map((licence) => ({ licenceId: licence.id, clinicName: licence.clinic.name, plan: licence.plan.name, endsAt: licence.endsAt, daysLeft: Math.ceil((licence.endsAt.getTime() - now.getTime()) / DAY_MS) }))
        .filter((row) => row.daysLeft <= 30)
        .sort((a, b) => a.daysLeft - b.daysLeft),
      installations: health,
      criticalIncidents: findings.filter((finding) => finding.severity === 'CRITICAL'),
      recentActivity: journal.entries,
    };
  }

  /** ANIMA's consolidated report: findings, intervention priorities and recommendations. */
  async animaReport(actorId: string | undefined) {
    const actor = await this.access.requireDev(actorId);
    const snapshot = await this.snapshot(actorId);
    const findings = animaFindings(snapshot);
    const priorities = animaPriorities(findings);
    const bySeverity = { CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0 };
    for (const finding of findings) bySeverity[finding.severity] += 1;
    const usage = snapshot.logins.map((row) => ({ clinicId: row.clinicId, clinicName: snapshot.clinics.find((clinic) => clinic.id === row.clinicId)?.name ?? '', current: row.current, previous: row.previous }));
    const renewalRisks = findings.filter((finding) => finding.kind === 'RENEWAL_RISK' || finding.kind === 'UNPAID');
    const recommendations = [...new Set(findings.slice(0, 8).map((finding) => `${finding.clinicName ? `${finding.clinicName} — ` : ''}${finding.recommendation}`))];
    await this.access.audit(this.prisma, { actorId: actor.id, action: 'TECHNICAL_INTERVENTION', target: 'anima', summary: `Rapport ANIMA consulté : ${findings.length} constat(s)` });
    return {
      generatedAt: snapshot.now,
      dataBoundary: 'Métadonnées techniques, statistiques agrégées et événements autorisés uniquement. Aucun contenu médical.',
      summary: { establishments: snapshot.clinics.length, installations: snapshot.installations.length, bySeverity },
      findings,
      priorities,
      renewalRisks,
      usage,
      recommendations,
    };
  }

  async animaAsk(actorId: string | undefined, question?: string) {
    const actor = await this.access.requireDev(actorId);
    const text = String(question ?? '').trim().slice(0, 500);
    if (!text) throw new BadRequestException('Posez une question à ANIMA.');
    const result = animaAnswer(text, animaFindings(await this.snapshot(actorId)));
    await this.access.audit(this.prisma, { actorId: actor.id, action: result.refused ? 'SECURITY_EVENT' : 'TECHNICAL_INTERVENTION', target: 'anima', summary: `${result.refused ? 'Question refusée (contenu médical)' : 'Question à ANIMA'} : ${text.slice(0, 160)}` });
    return result;
  }
}
