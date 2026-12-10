import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { RoleSlug, UserStatus } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { ConsoleAccessService, requireText, toNumber } from './console-access.service';
import { DAY_MS, DIRECTOR_FUNCTIONS, effectiveLicenceStatus, installationHealth } from './console-rules';

const GROUP_ROLES = ['CENTRAL_HOSPITAL', 'HOSPITAL', 'CLINIC', 'DIAGNOSTIC_CENTER', 'PHARMACY', 'HEALTH_CENTER', 'MEMBER'];
const userSelect = { id: true, displayName: true, email: true, username: true, phone: true, status: true, clinicId: true, primaryRole: true, createdAt: true } as const;

/** Establishments, hospital groups, general managers and their scopes. */
@Injectable()
export class ConsoleOrganisationService {
  constructor(private readonly prisma: PrismaService, private readonly access: ConsoleAccessService) {}

  /** Detailed record of one establishment: institutional, commercial and technical metadata only. */
  async clinicRecord(actorId: string | undefined, clinicId: string) {
    await this.access.requireDev(actorId);
    const now = new Date();
    const clinic = await this.prisma.clinic.findFirst({ where: { id: clinicId, deletedAt: null } });
    if (!clinic) throw new NotFoundException('Établissement introuvable ou archivé.');
    const weekAgo = new Date(now.getTime() - 7 * DAY_MS);
    const [layers, modules, manager, licences, invoices, installations, deployments, directors, group, history, users, activeUsers, logins7d, openTickets] = await Promise.all([
      this.prisma.platformLayerConfiguration.findUnique({ where: { clinicId }, select: { enabledLayers: true, configuredAt: true } }),
      this.prisma.clinicModuleConfiguration.findUnique({ where: { clinicId }, select: { preset: true, enabledModules: true, updatedAt: true } }),
      this.prisma.user.findFirst({ where: { clinicId, primaryRole: RoleSlug.SUPER_ADMIN, deletedAt: null }, select: userSelect }),
      this.prisma.platformLicence.findMany({ where: { clinicId }, include: { plan: { select: { name: true, code: true, layers: true, modules: true } } }, orderBy: { startsAt: 'desc' }, take: 10 }),
      this.prisma.platformInvoice.findMany({ where: { clinicId }, include: { payments: { select: { amount: true, kind: true } } }, orderBy: { issuedAt: 'desc' }, take: 20 }),
      this.prisma.platformInstallation.findMany({ where: { clinicId }, orderBy: { createdAt: 'asc' } }),
      this.prisma.platformDeployment.findMany({ where: { clinicId }, include: { release: { select: { version: true } } }, orderBy: { createdAt: 'desc' }, take: 10 }),
      this.prisma.directorAssignment.findMany({ where: { clinicId, revokedAt: null } }),
      this.prisma.hospitalGroupMember.findUnique({ where: { clinicId }, include: { group: { select: { id: true, name: true } } } }),
      this.prisma.platformAuditEvent.findMany({ where: { clinicId }, orderBy: { createdAt: 'desc' }, take: 30 }),
      this.prisma.user.count({ where: { clinicId, deletedAt: null } }),
      this.prisma.user.count({ where: { clinicId, deletedAt: null, status: UserStatus.ACTIVE } }),
      this.prisma.loginAttempt.count({ where: { occurredAt: { gte: weekAgo }, result: 'SUCCESS', user: { clinicId } } }).catch(() => null),
      this.prisma.platformSupportTicket.count({ where: { clinicId, status: { notIn: ['RESOLVED', 'CLOSED'] } } }),
    ]);
    const directorUsers = await this.prisma.user.findMany({ where: { id: { in: directors.map((row) => row.userId) } }, select: userSelect });
    const provisioningHistory = await this.prisma.auditTrail.findMany({ where: { entity: { in: ['CLINIC', 'Clinic', 'ClinicModuleConfiguration', 'PlatformLayerConfiguration'] }, entityId: clinicId }, orderBy: { changedAt: 'desc' }, take: 30, select: { id: true, action: true, entity: true, changedAt: true, actorId: true } });
    return {
      clinic,
      layers,
      modules,
      manager,
      group: group ? { id: group.group.id, name: group.group.name, role: group.role } : null,
      directors: directors.map((row) => ({ ...row, user: directorUsers.find((user) => user.id === row.userId) ?? null })),
      licences: licences.map((licence) => ({ ...licence, effectiveStatus: effectiveLicenceStatus(licence, now) })),
      invoices: invoices.map((invoice) => {
        const paid = invoice.payments.reduce((sum, payment) => sum + (payment.kind === 'REFUND' ? -1 : 1) * toNumber(payment.amount), 0);
        return { id: invoice.id, number: invoice.number, label: invoice.label, amount: toNumber(invoice.amount), currency: invoice.currency, dueAt: invoice.dueAt, status: invoice.status, paid };
      }),
      installations: installations.map((installation) => ({ ...installation, keyHash: undefined, health: installationHealth(installation.lastHeartbeatAt, now) })),
      deployments,
      indicators: { users, activeUsers, logins7d, openTickets },
      history: [
        ...history.map((row) => ({ id: row.id, at: row.createdAt, action: row.action, summary: row.summary })),
        ...provisioningHistory.map((row) => ({ id: row.id, at: row.changedAt, action: `${row.entity}:${row.action}`, summary: 'Provisionnement' })),
      ].sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, 40),
    };
  }

  // ─── Hospital groups ────────────────────────────────────────────────
  async groups(actorId: string | undefined) {
    await this.access.requireDev(actorId);
    const groups = await this.prisma.hospitalGroup.findMany({ include: { members: { include: { clinic: { select: { id: true, name: true, establishmentType: true, status: true } } } } }, orderBy: { name: 'asc' } });
    return groups;
  }

  async createGroup(actorId: string | undefined, dto: { name?: string; code?: string; description?: string; headquartersClinicId?: string }) {
    const actor = await this.access.requireDev(actorId);
    const name = requireText(dto.name, 'Le nom du groupe', 160);
    if (dto.headquartersClinicId) await this.access.requireClinic(dto.headquartersClinicId);
    return this.prisma.$transaction(async (tx) => {
      const group = await tx.hospitalGroup.create({ data: { name, code: dto.code?.trim() || null, description: dto.description?.trim() || null, headquartersClinicId: dto.headquartersClinicId || null, createdById: actor.id } });
      await this.access.audit(tx, { actorId: actor.id, action: 'GROUP_CHANGED', target: group.id, summary: `Groupe hospitalier créé : ${name}` });
      return group;
    });
  }

  async updateGroup(actorId: string | undefined, groupId: string, dto: { name?: string; description?: string; headquartersClinicId?: string | null; status?: string }) {
    const actor = await this.access.requireDev(actorId);
    if (dto.headquartersClinicId) await this.access.requireClinic(dto.headquartersClinicId);
    return this.prisma.$transaction(async (tx) => {
      const group = await tx.hospitalGroup.update({ where: { id: groupId }, data: { ...(dto.name ? { name: dto.name.trim() } : {}), ...(dto.description !== undefined ? { description: dto.description?.trim() || null } : {}), ...(dto.headquartersClinicId !== undefined ? { headquartersClinicId: dto.headquartersClinicId || null } : {}), ...(dto.status ? { status: dto.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE' } : {}) } });
      await this.access.audit(tx, { actorId: actor.id, action: 'GROUP_CHANGED', target: group.id, summary: `Groupe hospitalier modifié : ${group.name}` });
      return group;
    });
  }

  /** Membership is organisational only: it never opens one establishment's records to another. */
  async addMember(actorId: string | undefined, groupId: string, dto: { clinicId?: string; role?: string }) {
    const actor = await this.access.requireDev(actorId);
    const clinic = await this.access.requireClinic(requireText(dto.clinicId, 'L’établissement'));
    const role = GROUP_ROLES.includes(String(dto.role)) ? String(dto.role) : 'MEMBER';
    const existing = await this.prisma.hospitalGroupMember.findUnique({ where: { clinicId: clinic.id } });
    if (existing && existing.groupId !== groupId) throw new ConflictException('Cet établissement appartient déjà à un autre groupe.');
    return this.prisma.$transaction(async (tx) => {
      const member = await tx.hospitalGroupMember.upsert({ where: { clinicId: clinic.id }, create: { groupId, clinicId: clinic.id, role }, update: { role } });
      await this.access.audit(tx, { actorId: actor.id, action: 'GROUP_CHANGED', clinicId: clinic.id, target: groupId, summary: `${clinic.name} rattaché au groupe (${role})` });
      return member;
    });
  }

  async removeMember(actorId: string | undefined, groupId: string, clinicId: string) {
    const actor = await this.access.requireDev(actorId);
    const member = await this.prisma.hospitalGroupMember.findUnique({ where: { clinicId } });
    if (!member || member.groupId !== groupId) throw new NotFoundException('Cet établissement ne fait pas partie de ce groupe.');
    return this.prisma.$transaction(async (tx) => {
      await tx.hospitalGroupMember.delete({ where: { clinicId } });
      await this.access.audit(tx, { actorId: actor.id, action: 'GROUP_CHANGED', clinicId, target: groupId, summary: 'Établissement retiré du groupe' });
      return { removed: true };
    });
  }

  // ─── General managers (DG) and administrators ──────────────────────
  async administrators(actorId: string | undefined) {
    await this.access.requireDev(actorId);
    const [admins, assignments, clinics] = await Promise.all([
      this.prisma.user.findMany({ where: { deletedAt: null, primaryRole: { in: [RoleSlug.SUPER_ADMIN, RoleSlug.ADMIN] } }, select: userSelect, orderBy: { displayName: 'asc' } }),
      this.prisma.directorAssignment.findMany({ where: { revokedAt: null } }),
      this.prisma.clinic.findMany({ where: { deletedAt: null }, select: { id: true, name: true } }),
    ]);
    const clinicName = new Map(clinics.map((clinic) => [clinic.id, clinic.name]));
    return {
      functions: DIRECTOR_FUNCTIONS,
      administrators: admins.map((user) => ({
        ...user,
        clinicName: user.clinicId ? clinicName.get(user.clinicId) ?? null : null,
        assignments: assignments.filter((row) => row.userId === user.id).map((row) => ({ ...row, clinicName: clinicName.get(row.clinicId) ?? null })),
      })),
    };
  }

  /**
   * Gives a general manager a scope on one establishment, for listed functions.
   * Permissions are per establishment and per function, never a global role.
   */
  async assignDirector(actorId: string | undefined, dto: { userId?: string; clinicId?: string; functions?: string[]; isMain?: boolean }) {
    const actor = await this.access.requireDev(actorId);
    const userId = requireText(dto.userId, 'Le compte');
    const clinic = await this.access.requireClinic(requireText(dto.clinicId, 'L’établissement'));
    const user = await this.prisma.user.findFirst({ where: { id: userId, deletedAt: null }, select: { id: true, primaryRole: true, displayName: true, clinicId: true } });
    if (!user || (user.primaryRole !== RoleSlug.SUPER_ADMIN && user.primaryRole !== RoleSlug.ADMIN)) throw new BadRequestException('Seul un compte de direction (Super Admin ou administrateur) peut devenir DG.');
    const functions = [...new Set((dto.functions ?? []).filter((value) => (DIRECTOR_FUNCTIONS as readonly string[]).includes(value)))];
    if (!functions.length) throw new BadRequestException('Choisissez au moins une fonction (direction, finance, RH…).');
    return this.prisma.$transaction(async (tx) => {
      const active = await tx.directorAssignment.findMany({ where: { userId, revokedAt: null } });
      const isMain = Boolean(dto.isMain) || (!active.length && user.clinicId === clinic.id);
      if (isMain) await tx.directorAssignment.updateMany({ where: { userId, revokedAt: null, isMain: true, clinicId: { not: clinic.id } }, data: { isMain: false } });
      const current = active.find((row) => row.clinicId === clinic.id);
      const row = current
        ? await tx.directorAssignment.update({ where: { id: current.id }, data: { functions, isMain } })
        : await tx.directorAssignment.create({ data: { userId, clinicId: clinic.id, functions, isMain, grantedById: actor.id } });
      await this.access.audit(tx, { actorId: actor.id, action: current ? 'PERMISSIONS_CHANGED' : 'DIRECTOR_ASSIGNED', clinicId: clinic.id, target: userId, summary: `${user.displayName} : ${functions.join(', ')} sur ${clinic.name}${isMain ? ' (établissement principal)' : ''}`, metadata: { functions, isMain } });
      return row;
    });
  }

  async revokeDirector(actorId: string | undefined, assignmentId: string) {
    const actor = await this.access.requireDev(actorId);
    const row = await this.prisma.directorAssignment.findFirst({ where: { id: assignmentId, revokedAt: null } });
    if (!row) throw new NotFoundException('Affectation introuvable ou déjà retirée.');
    return this.prisma.$transaction(async (tx) => {
      const revoked = await tx.directorAssignment.update({ where: { id: row.id }, data: { revokedAt: new Date(), revokedById: actor.id, isMain: false } });
      await this.access.audit(tx, { actorId: actor.id, action: 'DIRECTOR_REVOKED', clinicId: row.clinicId, target: row.userId, summary: 'Établissement retiré du périmètre du DG' });
      return revoked;
    });
  }

  /** Establishments a general manager may reach. A clinic outside this list stays closed. */
  async directorScope(userId: string): Promise<string[]> {
    const rows = await this.prisma.directorAssignment.findMany({ where: { userId, revokedAt: null }, select: { clinicId: true } });
    return rows.map((row) => row.clinicId);
  }

  async setAccountStatus(actorId: string | undefined, userId: string, dto: { status?: string; reason?: string }) {
    const actor = await this.access.requireDev(actorId);
    const user = await this.prisma.user.findFirst({ where: { id: userId, deletedAt: null }, select: { id: true, primaryRole: true, displayName: true, clinicId: true } });
    if (!user || user.primaryRole === RoleSlug.DEV || user.primaryRole === RoleSlug.PATIENT) throw new NotFoundException('Compte d’administration introuvable.');
    const status = dto.status === 'ACTIVE' ? UserStatus.ACTIVE : dto.status === 'REVOKED' ? UserStatus.INACTIVE : UserStatus.SUSPENDED;
    const reason = requireText(dto.reason, 'Le motif');
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.user.update({ where: { id: user.id }, data: { status }, select: userSelect });
      if (status !== UserStatus.ACTIVE) {
        await tx.session.updateMany({ where: { userId: user.id, status: 'ACTIVE' }, data: { status: 'REVOKED', revokedAt: new Date(), revocationReason: `Console plateforme : ${reason}`.slice(0, 200) } });
        if (dto.status === 'REVOKED') await tx.directorAssignment.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date(), revokedById: actor.id, isMain: false } });
      }
      await this.access.audit(tx, { actorId: actor.id, action: status === UserStatus.ACTIVE ? 'ACCOUNT_REACTIVATED' : 'ACCOUNT_SUSPENDED', clinicId: user.clinicId, target: user.id, summary: `${user.displayName} : ${dto.status ?? 'SUSPENDED'} — ${reason}` });
      return updated;
    });
  }

  async accountHistory(actorId: string | undefined, userId: string) {
    await this.access.requireDev(actorId);
    const [platform, trail] = await Promise.all([
      this.prisma.platformAuditEvent.findMany({ where: { target: userId }, orderBy: { createdAt: 'desc' }, take: 50 }),
      this.prisma.auditTrail.findMany({ where: { OR: [{ entityId: userId }, { actorId: userId, entity: { in: ['User', 'USER', 'UserRole', 'ROLE'] } }] }, orderBy: { changedAt: 'desc' }, take: 50, select: { id: true, entity: true, action: true, changedAt: true } }),
    ]);
    return [
      ...platform.map((row) => ({ id: row.id, at: row.createdAt, action: row.action, summary: row.summary })),
      ...trail.map((row) => ({ id: row.id, at: row.changedAt, action: `${row.entity}:${row.action}`, summary: 'Administration de l’établissement' })),
    ].sort((a, b) => b.at.getTime() - a.at.getTime());
  }
}
