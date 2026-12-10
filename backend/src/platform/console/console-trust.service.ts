import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, RoleSlug, UserStatus } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { ConsoleAccessService, PLATFORM_AUDIT_ACTIONS, requireText } from './console-access.service';
import { DAY_MS, TICKET_PRIORITIES, TICKET_TARGET_HOURS, ticketOverdue } from './console-rules';

const SEVERITIES = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'];
const TICKET_STATUSES = ['OPEN', 'IN_PROGRESS', 'WAITING', 'RESOLVED', 'CLOSED'];
const TICKET_CATEGORIES = ['TECHNICAL', 'ACCOUNT', 'BILLING', 'TRAINING', 'SECURITY', 'OTHER'];
const ACCESS_SCOPES = ['ONE_PATIENT_RECORD', 'TECHNICAL_DIAGNOSIS', 'DATA_MIGRATION', 'LEGAL_REQUEST'];

/** Default retention and data-protection policy (editable by the owner). */
export const DEFAULT_RETENTION = {
  medicalRecordsYears: 20,
  auditJournalYears: 10,
  platformLogsDays: 365,
  backupsDays: 90,
  medicalAccessMaxHours: 24,
  dataOwnership: 'Les données médicales appartiennent à l’établissement et à ses patients. Le propriétaire du logiciel n’y accède qu’exceptionnellement, sur demande justifiée, autorisée par l’établissement et auditée.',
};

/** Security, compliance, support and the platform journal. */
@Injectable()
export class ConsoleTrustService {
  constructor(private readonly prisma: PrismaService, private readonly access: ConsoleAccessService) {}

  // ─── Security and compliance ────────────────────────────────────────
  async security(actorId: string | undefined) {
    await this.access.requireDev(actorId);
    const now = new Date();
    const since = new Date(now.getTime() - DAY_MS);
    const [events, suspended, pinLocked, failedLogins, installations, accessRequests, policy] = await Promise.all([
      this.prisma.platformSecurityEvent.findMany({ include: { clinic: { select: { name: true } } }, orderBy: [{ status: 'asc' }, { detectedAt: 'desc' }], take: 200 }),
      this.prisma.user.findMany({ where: { deletedAt: null, status: { in: [UserStatus.SUSPENDED, UserStatus.INACTIVE] }, primaryRole: { not: RoleSlug.PATIENT } }, select: { id: true, displayName: true, clinicId: true, status: true, primaryRole: true }, take: 100 }),
      this.prisma.user.count({ where: { pinLockedUntil: { gt: now } } }),
      this.prisma.loginAttempt.findMany({ where: { occurredAt: { gte: since }, result: 'FAILURE' }, select: { username: true, ipAddress: true, user: { select: { clinicId: true } } } }).catch(() => []),
      this.prisma.platformInstallation.findMany({ select: { clinicId: true, name: true, lastBackupAt: true, lastBackupOk: true } }),
      this.prisma.medicalAccessRequest.findMany({ include: { clinic: { select: { name: true } } }, orderBy: { createdAt: 'desc' }, take: 50 }),
      this.retention(),
    ]);
    // Suspicious logins: 5 failures or more on one account or one address within 24 h (counts only).
    const byKey = new Map<string, { key: string; kind: string; failures: number; clinicId: string | null }>();
    for (const attempt of failedLogins) {
      for (const [kind, value] of [['ACCOUNT', attempt.username], ['ADDRESS', attempt.ipAddress]] as const) {
        if (!value) continue;
        const key = `${kind}:${value}`;
        const row = byKey.get(key) ?? { key: value, kind, failures: 0, clinicId: attempt.user?.clinicId ?? null };
        row.failures += 1;
        byKey.set(key, row);
      }
    }
    return {
      events,
      suspiciousLogins: [...byKey.values()].filter((row) => row.failures >= 5).sort((a, b) => b.failures - a.failures),
      failedLogins24h: failedLogins.length,
      blockedAccounts: suspended,
      pinLockedAccounts: pinLocked,
      backups: installations.map((row) => ({ ...row, stale: !row.lastBackupAt || now.getTime() - row.lastBackupAt.getTime() > 2 * DAY_MS || row.lastBackupOk === false })),
      accessRequests,
      retention: policy,
    };
  }

  async recordSecurityEvent(actorId: string | undefined, dto: { clinicId?: string; kind?: string; severity?: string; summary?: string }) {
    const actor = await this.access.requireDev(actorId);
    if (dto.clinicId) await this.access.requireClinic(dto.clinicId);
    return this.prisma.$transaction(async (tx) => {
      const event = await tx.platformSecurityEvent.create({ data: { clinicId: dto.clinicId || null, kind: requireText(dto.kind, 'Le type', 60).toUpperCase(), severity: SEVERITIES.includes(String(dto.severity)) ? String(dto.severity) : 'MEDIUM', summary: requireText(dto.summary, 'La description', 500) } });
      await this.access.audit(tx, { actorId: actor.id, action: 'SECURITY_EVENT', clinicId: event.clinicId, target: event.id, summary: `Incident de sécurité ${event.severity} : ${event.kind}` });
      return event;
    });
  }

  async resolveSecurityEvent(actorId: string | undefined, eventId: string, note?: string) {
    const actor = await this.access.requireDev(actorId);
    return this.prisma.$transaction(async (tx) => {
      const event = await tx.platformSecurityEvent.update({ where: { id: eventId }, data: { status: 'RESOLVED', resolvedAt: new Date(), resolvedById: actor.id } });
      await this.access.audit(tx, { actorId: actor.id, action: 'SECURITY_EVENT', clinicId: event.clinicId, target: event.id, summary: `Incident résolu : ${event.kind}${note ? ` — ${note.slice(0, 200)}` : ''}` });
      return event;
    });
  }

  /**
   * Isolation checks between establishments, run against PostgreSQL itself:
   * tables without forced RLS, and the policy predicate evaluated for a probe establishment.
   */
  async isolationCheck(actorId: string | undefined) {
    const actor = await this.access.requireDev(actorId);
    const unprotected = await this.prisma.$queryRaw<Array<{ table_name: string }>>`SELECT "table_name" FROM "aulia_unprotected_tenant_tables"()`;
    const probe = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.user_role', 'ADMIN', true), set_config('app.clinic_id', 'isolation-probe-a', true)`;
      const rows = await tx.$queryRaw<Array<{ own: boolean; other: boolean }>>`SELECT "aulia_clinic_reference_visible"('isolation-probe-a') AS own, "aulia_clinic_reference_visible"('isolation-probe-b') AS other`;
      return rows[0];
    });
    const result = { checkedAt: new Date(), unprotectedTables: unprotected.map((row) => row.table_name), crossTenantBlocked: probe?.own === true && probe?.other === false, ok: !unprotected.length && probe?.own === true && probe?.other === false };
    await this.access.audit(this.prisma, { actorId: actor.id, action: 'TECHNICAL_INTERVENTION', summary: `Contrôle d’isolation : ${result.ok ? 'conforme' : 'ANOMALIE'}`, metadata: { unprotected: result.unprotectedTables, crossTenantBlocked: result.crossTenantBlocked } });
    if (!result.ok) await this.prisma.platformSecurityEvent.create({ data: { kind: 'ISOLATION_ANOMALY', severity: 'CRITICAL', summary: `Contrôle d’isolation en échec : ${result.unprotectedTables.join(', ') || 'prédicat inter-établissements'}` } });
    return result;
  }

  async retention() {
    const row = await this.prisma.platformPolicy.findUnique({ where: { key: 'retention' } });
    return { ...DEFAULT_RETENTION, ...((row?.value as Partial<typeof DEFAULT_RETENTION> | undefined) ?? {}) } as typeof DEFAULT_RETENTION;
  }

  async saveRetention(actorId: string | undefined, dto: Partial<typeof DEFAULT_RETENTION>) {
    const actor = await this.access.requireDev(actorId);
    const bounded = (value: unknown, fallback: number, min: number, max: number) => Math.max(min, Math.min(max, Math.trunc(Number(value ?? fallback)) || fallback));
    const current = await this.retention();
    const value = {
      medicalRecordsYears: bounded(dto.medicalRecordsYears, current.medicalRecordsYears, 10, 100),
      auditJournalYears: bounded(dto.auditJournalYears, current.auditJournalYears, 5, 100),
      platformLogsDays: bounded(dto.platformLogsDays, current.platformLogsDays, 30, 3650),
      backupsDays: bounded(dto.backupsDays, current.backupsDays, 7, 3650),
      medicalAccessMaxHours: bounded(dto.medicalAccessMaxHours, current.medicalAccessMaxHours, 1, 72),
      dataOwnership: DEFAULT_RETENTION.dataOwnership,
    };
    return this.prisma.$transaction(async (tx) => {
      await tx.platformPolicy.upsert({ where: { key: 'retention' }, create: { key: 'retention', value, updatedById: actor.id }, update: { value, updatedById: actor.id } });
      await this.access.audit(tx, { actorId: actor.id, action: 'SECURITY_SETTING_CHANGED', target: 'retention', summary: 'Politique de conservation et de protection modifiée', metadata: value });
      return value;
    });
  }

  // ─── Exceptional access to medical content ──────────────────────────
  /** The owner asks; only the establishment's Super Admin can authorise, for a limited time. */
  async requestMedicalAccess(actorId: string | undefined, dto: { clinicId?: string; reason?: string; scope?: string }) {
    const actor = await this.access.requireDev(actorId);
    const clinic = await this.access.requireClinic(requireText(dto.clinicId, 'L’établissement'));
    const reason = requireText(dto.reason, 'La justification', 1000);
    if (reason.length < 20) throw new BadRequestException('La justification doit être précise (20 caractères au moins).');
    const scope = ACCESS_SCOPES.includes(String(dto.scope)) ? String(dto.scope) : 'TECHNICAL_DIAGNOSIS';
    return this.prisma.$transaction(async (tx) => {
      const request = await tx.medicalAccessRequest.create({ data: { clinicId: clinic.id, requestedById: actor.id, reason, scope } });
      await this.access.audit(tx, { actorId: actor.id, action: 'MEDICAL_ACCESS_REQUESTED', clinicId: clinic.id, target: request.id, summary: `Demande d’accès exceptionnel (${scope}) à ${clinic.name}` });
      return request;
    });
  }

  /** Requests waiting for the caller's establishment (Super Admin side). */
  async pendingMedicalAccess(userId: string | undefined) {
    const user = await this.establishmentHead(userId);
    return this.prisma.medicalAccessRequest.findMany({ where: { clinicId: user.clinicId! }, orderBy: { createdAt: 'desc' }, take: 50 });
  }

  async decideMedicalAccess(userId: string | undefined, requestId: string, dto: { approve?: boolean; note?: string }) {
    const user = await this.establishmentHead(userId);
    const policy = await this.retention();
    const request = await this.prisma.medicalAccessRequest.findFirst({ where: { id: requestId, clinicId: user.clinicId!, status: 'REQUESTED' } });
    if (!request) throw new NotFoundException('Demande introuvable ou déjà traitée.');
    const approve = dto.approve === true;
    return this.prisma.$transaction(async (tx) => {
      const decided = await tx.medicalAccessRequest.update({ where: { id: request.id }, data: { status: approve ? 'APPROVED' : 'REJECTED', decidedById: user.id, decidedAt: new Date(), decisionNote: dto.note?.slice(0, 500) || null, expiresAt: approve ? new Date(Date.now() + policy.medicalAccessMaxHours * 3_600_000) : null } });
      await this.access.audit(tx, { actorId: user.id, action: 'MEDICAL_ACCESS_DECIDED', clinicId: request.clinicId, target: request.id, summary: `Accès exceptionnel ${approve ? `autorisé ${policy.medicalAccessMaxHours} h` : 'refusé'} par l’établissement` });
      return decided;
    });
  }

  private async establishmentHead(userId: string | undefined) {
    const user = userId ? await this.prisma.user.findUnique({ where: { id: userId }, select: { id: true, primaryRole: true, clinicId: true, status: true } }) : null;
    if (!user || user.status !== 'ACTIVE' || user.primaryRole !== RoleSlug.SUPER_ADMIN || !user.clinicId) throw new ForbiddenException('Seul le Super Admin de l’établissement décide des accès exceptionnels.');
    return user;
  }

  // ─── Support ────────────────────────────────────────────────────────
  async tickets(actorId: string | undefined) {
    await this.access.requireDev(actorId);
    const now = new Date();
    const tickets = await this.prisma.platformSupportTicket.findMany({ include: { clinic: { select: { name: true } } }, orderBy: { createdAt: 'desc' }, take: 300 });
    const rank = (priority: string) => (TICKET_PRIORITIES as readonly string[]).indexOf(priority);
    const resolved = tickets.filter((ticket) => ticket.resolvedAt);
    const averageHours = resolved.length ? Math.round(resolved.reduce((sum, ticket) => sum + (ticket.resolvedAt!.getTime() - ticket.createdAt.getTime()), 0) / resolved.length / 3_600_000) : null;
    return {
      targets: TICKET_TARGET_HOURS,
      averageResolutionHours: averageHours,
      tickets: tickets.map((ticket) => ({ ...ticket, overdue: ticketOverdue(ticket, now) })).sort((a, b) => Number(['RESOLVED', 'CLOSED'].includes(a.status)) - Number(['RESOLVED', 'CLOSED'].includes(b.status)) || rank(a.priority) - rank(b.priority) || b.createdAt.getTime() - a.createdAt.getTime()),
    };
  }

  async createTicket(actorId: string | undefined, dto: { clinicId?: string; subject?: string; description?: string; category?: string; priority?: string; assignedToName?: string }) {
    const actor = await this.access.requireDev(actorId);
    if (dto.clinicId) await this.access.requireClinic(dto.clinicId);
    return this.prisma.$transaction(async (tx) => {
      const ticket = await tx.platformSupportTicket.create({ data: { clinicId: dto.clinicId || null, subject: requireText(dto.subject, 'L’objet', 200), description: requireText(dto.description, 'La description', 4000), category: TICKET_CATEGORIES.includes(String(dto.category)) ? String(dto.category) : 'TECHNICAL', priority: (TICKET_PRIORITIES as readonly string[]).includes(String(dto.priority)) ? String(dto.priority) : 'NORMAL', assignedToName: dto.assignedToName?.trim() || null, openedById: actor.id, history: [{ at: new Date().toISOString(), by: actor.displayName, note: 'Ticket ouvert' }] } });
      await this.access.audit(tx, { actorId: actor.id, action: 'SUPPORT_TICKET', clinicId: ticket.clinicId, target: ticket.id, summary: `Ticket ${ticket.priority} : ${ticket.subject}` });
      return ticket;
    });
  }

  async updateTicket(actorId: string | undefined, ticketId: string, dto: { status?: string; priority?: string; assignedToName?: string; note?: string }) {
    const actor = await this.access.requireDev(actorId);
    const ticket = await this.prisma.platformSupportTicket.findUnique({ where: { id: ticketId } });
    if (!ticket) throw new NotFoundException('Ticket introuvable.');
    const status = TICKET_STATUSES.includes(String(dto.status)) ? String(dto.status) : ticket.status;
    const priority = (TICKET_PRIORITIES as readonly string[]).includes(String(dto.priority)) ? String(dto.priority) : ticket.priority;
    const changes = [status !== ticket.status ? `statut ${status}` : '', priority !== ticket.priority ? `priorité ${priority}` : '', dto.assignedToName !== undefined && dto.assignedToName !== ticket.assignedToName ? `affecté à ${dto.assignedToName || 'personne'}` : ''].filter(Boolean);
    const note = [changes.join(', '), dto.note?.trim()].filter(Boolean).join(' — ');
    if (!note) throw new BadRequestException('Aucun changement.');
    const history = [...((ticket.history as Prisma.JsonArray) ?? []), { at: new Date().toISOString(), by: actor.displayName, note: note.slice(0, 1000) }];
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.platformSupportTicket.update({ where: { id: ticket.id }, data: { status, priority, ...(dto.assignedToName !== undefined ? { assignedToName: dto.assignedToName?.trim() || null } : {}), history: history as Prisma.InputJsonValue, firstResponseAt: ticket.firstResponseAt ?? new Date(), resolvedAt: ['RESOLVED', 'CLOSED'].includes(status) ? ticket.resolvedAt ?? new Date() : null } });
      await this.access.audit(tx, { actorId: actor.id, action: 'TECHNICAL_INTERVENTION', clinicId: ticket.clinicId, target: ticket.id, summary: `Ticket « ${ticket.subject} » : ${note.slice(0, 200)}` });
      return updated;
    });
  }

  // ─── Platform journal ───────────────────────────────────────────────
  async journal(actorId: string | undefined, filters: { action?: string; clinicId?: string; limit?: string }) {
    await this.access.requireDev(actorId);
    const take = Math.min(500, Math.max(10, Number(filters.limit) || 200));
    const action = filters.action && (PLATFORM_AUDIT_ACTIONS as readonly string[]).includes(filters.action) ? filters.action : undefined;
    const devIds = (await this.prisma.user.findMany({ where: { primaryRole: RoleSlug.DEV }, select: { id: true } })).map((row) => row.id);
    // Provisioning steps done by the owner (creation, layers, modules, activation) are journaled by the existing audit trail.
    const provisioningWhere = action ? { id: '00000000-0000-0000-0000-000000000000' } : { actorId: { in: devIds }, ...(filters.clinicId ? { entityId: filters.clinicId } : {}) };
    const [events, provisioning, actors, clinics] = await Promise.all([
      this.prisma.platformAuditEvent.findMany({ where: { ...(action ? { action } : {}), ...(filters.clinicId ? { clinicId: filters.clinicId } : {}) }, orderBy: { createdAt: 'desc' }, take }),
      this.prisma.auditTrail.findMany({ where: provisioningWhere, orderBy: { changedAt: 'desc' }, take, select: { id: true, actorId: true, entity: true, entityId: true, action: true, changedAt: true } }),
      this.prisma.user.findMany({ where: { OR: [{ primaryRole: RoleSlug.DEV }, { primaryRole: RoleSlug.SUPER_ADMIN }] }, select: { id: true, displayName: true } }),
      this.prisma.clinic.findMany({ select: { id: true, name: true } }),
    ]);
    const actorName = new Map(actors.map((row) => [row.id, row.displayName]));
    const clinicName = new Map(clinics.map((row) => [row.id, row.name]));
    return {
      actions: PLATFORM_AUDIT_ACTIONS,
      entries: [
        ...events.map((row) => ({ id: row.id, at: row.createdAt, action: row.action, actor: row.actorId ? actorName.get(row.actorId) ?? row.actorId : 'Système', clinic: row.clinicId ? clinicName.get(row.clinicId) ?? null : null, summary: row.summary })),
        ...provisioning.map((row) => ({ id: row.id, at: row.changedAt, action: `PROVISIONING_${row.action}`, actor: row.actorId ? actorName.get(row.actorId) ?? row.actorId : 'Système', clinic: clinicName.get(row.entityId) ?? null, summary: `${row.entity} ${row.action}` })),
      ].sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, take),
    };
  }
}
