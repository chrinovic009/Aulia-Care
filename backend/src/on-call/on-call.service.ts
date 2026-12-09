import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, RoleSlug } from '@prisma/client';
import { AuthenticatedActor, ClinicContextService, OperationalClinicActor } from '../core/clinic-context.service';
import { PrismaService } from '../prisma/prisma.service';
import { coverageGaps, isLineKind, LINE_KINDS, ON_CALL_ROLES, overlaps, validateLineRoles, validateShiftPeriod } from './on-call-rules';

const MANAGERS: RoleSlug[] = [RoleSlug.MEDICAL_DIRECTOR, RoleSlug.ADMIN, RoleSlug.SUPER_ADMIN];
const NOT_STAFF: string[] = [RoleSlug.PATIENT, RoleSlug.DEV];
const text = (value: unknown, max = 500) => (typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null);
const person = { id: true, displayName: true, firstName: true, lastName: true, primaryRole: true, specialty: true, phone: true } as const;

/**
 * Medical on-call roster: who is on duty or reachable now, the planning of
 * each line, and the periods nobody covers. Planned by the medical director
 * (or the administration), readable by all staff.
 */
@Injectable()
export class OnCallService {
  constructor(private readonly prisma: PrismaService, private readonly clinicContext: ClinicContextService) {}

  private async staff(input?: AuthenticatedActor) {
    const actor = await this.clinicContext.requireOperationalActor(input);
    if (!actor.primaryRole || NOT_STAFF.includes(actor.primaryRole)) throw new ForbiddenException('Réservé au personnel de l’établissement.');
    return actor;
  }
  private isManager(actor: OperationalClinicActor) {
    return MANAGERS.some((role) => actor.primaryRole === role || actor.roles.includes(role));
  }
  private async manager(input?: AuthenticatedActor) {
    const actor = await this.staff(input);
    if (!this.isManager(actor)) throw new ForbiddenException('Le planning des gardes est établi par le médecin directeur ou l’administration.');
    return actor;
  }

  reference() {
    return { kinds: LINE_KINDS, roles: ON_CALL_ROLES };
  }

  async lines(actorInput?: AuthenticatedActor) {
    const actor = await this.staff(actorInput);
    return this.prisma.onCallLine.findMany({ where: { clinicId: actor.clinicId }, orderBy: [{ active: 'desc' }, { name: 'asc' }] });
  }

  async createLine(input: { name?: string; kind?: string; roles?: unknown; serviceUnitId?: string }, actorInput?: AuthenticatedActor) {
    const actor = await this.manager(actorInput);
    const name = text(input.name, 120);
    if (!name || name.length < 3) throw new BadRequestException('Nom de la ligne de garde requis (ex. « Médecine interne — garde »).');
    if (!isLineKind(input.kind)) throw new BadRequestException('Type : garde sur place ou astreinte.');
    let roles: string[];
    try { roles = validateLineRoles(input.roles); } catch (error) { throw new BadRequestException((error as Error).message); }
    const serviceUnitId = text(input.serviceUnitId, 64);
    if (serviceUnitId && !(await this.prisma.serviceUnit.findFirst({ where: { id: serviceUnitId, clinicId: actor.clinicId, deletedAt: null }, select: { id: true } }))) throw new BadRequestException('Unité introuvable.');
    try {
      const line = await this.prisma.onCallLine.create({ data: { clinicId: actor.clinicId, name, kind: input.kind, roles, serviceUnitId, createdById: actor.id } });
      await this.prisma.auditTrail.create({ data: { actorId: actor.id, entity: 'OnCallLine', entityId: line.id, action: 'CREATE', after: { name, kind: line.kind, roles } } });
      return line;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException('Une ligne de garde porte déjà ce nom.');
      throw error;
    }
  }

  async setLineActive(id: string, active: boolean, actorInput?: AuthenticatedActor) {
    const actor = await this.manager(actorInput);
    const line = await this.prisma.onCallLine.findFirst({ where: { id, clinicId: actor.clinicId } });
    if (!line) throw new NotFoundException('Ligne de garde introuvable.');
    const updated = await this.prisma.onCallLine.update({ where: { id }, data: { active } });
    await this.prisma.auditTrail.create({ data: { actorId: actor.id, entity: 'OnCallLine', entityId: id, action: 'UPDATE', before: { active: line.active }, after: { active } } });
    return updated;
  }

  /** Candidates for a line: active staff whose primary profession is allowed on it. */
  async candidates(lineId: string, actorInput?: AuthenticatedActor) {
    const actor = await this.manager(actorInput);
    const line = await this.prisma.onCallLine.findFirst({ where: { id: lineId, clinicId: actor.clinicId } });
    if (!line) throw new NotFoundException('Ligne de garde introuvable.');
    return this.prisma.user.findMany({
      where: { clinicId: actor.clinicId, status: 'ACTIVE', deletedAt: null, primaryRole: { in: line.roles as RoleSlug[] } },
      select: person, orderBy: { lastName: 'asc' },
    });
  }

  async createShift(input: { lineId?: string; userId?: string; startsAt?: string; endsAt?: string; contactPhone?: string; note?: string }, actorInput?: AuthenticatedActor, now = new Date()) {
    const actor = await this.manager(actorInput);
    const startsAt = new Date(String(input.startsAt ?? ''));
    const endsAt = new Date(String(input.endsAt ?? ''));
    try { validateShiftPeriod(startsAt, endsAt, now); } catch (error) { throw new BadRequestException((error as Error).message); }
    const line = await this.prisma.onCallLine.findFirst({ where: { id: String(input.lineId ?? ''), clinicId: actor.clinicId } });
    if (!line || !line.active) throw new NotFoundException('Ligne de garde introuvable ou désactivée.');
    const userId = String(input.userId ?? '');
    return this.prisma.$transaction(async (tx) => {
      // One serialization point per person: two planners cannot book the same physician twice.
      await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${`on-call:${actor.clinicId}:${userId}`}))`);
      const user = await tx.user.findFirst({ where: { id: userId, clinicId: actor.clinicId, status: 'ACTIVE', deletedAt: null }, select: { ...person } });
      if (!user) throw new NotFoundException('Professionnel introuvable ou inactif.');
      if (!user.primaryRole || !line.roles.includes(user.primaryRole)) throw new BadRequestException(`${user.displayName} n’exerce pas une profession prévue sur cette ligne.`);
      const existing = await tx.onCallShift.findMany({
        where: { clinicId: actor.clinicId, userId, cancelledAt: null, startsAt: { lt: endsAt }, endsAt: { gt: startsAt } },
        include: { line: { select: { name: true } } },
      });
      const clash = existing.find((shift) => overlaps({ start: shift.startsAt, end: shift.endsAt }, { start: startsAt, end: endsAt }));
      if (clash) throw new ConflictException(`${user.displayName} est déjà de garde sur « ${clash.line.name} » sur cette période.`);
      const leave = await tx.leaveRequest.findFirst({
        where: { status: 'APPROVED', startDate: { lt: endsAt }, endDate: { gte: new Date(startsAt.getTime() - 86_399_999) }, employee: { userId, clinicId: actor.clinicId } },
        select: { leaveType: true, startDate: true, endDate: true },
      });
      if (leave) throw new ConflictException(`${user.displayName} est en congé approuvé (${leave.leaveType}) sur cette période.`);
      const shift = await tx.onCallShift.create({
        data: { clinicId: actor.clinicId, lineId: line.id, userId, startsAt, endsAt, contactPhone: text(input.contactPhone, 40), note: text(input.note), createdById: actor.id },
      });
      await tx.auditTrail.create({ data: { actorId: actor.id, entity: 'OnCallShift', entityId: shift.id, action: 'CREATE', after: { line: line.name, userId, startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString() } } });
      return shift;
    });
  }

  async cancelShift(id: string, reason: string | undefined, actorInput?: AuthenticatedActor) {
    const actor = await this.manager(actorInput);
    const why = text(reason);
    if (!why) throw new BadRequestException('Motif d’annulation requis (le remplaçant est à planifier).');
    const updated = await this.prisma.onCallShift.updateMany({ where: { id, clinicId: actor.clinicId, cancelledAt: null }, data: { cancelledAt: new Date(), cancelledById: actor.id, cancelReason: why } });
    if (updated.count !== 1) throw new NotFoundException('Garde introuvable ou déjà annulée.');
    await this.prisma.auditTrail.create({ data: { actorId: actor.id, entity: 'OnCallShift', entityId: id, action: 'UPDATE', after: { event: 'CANCELLED', reason: why } } });
    return { cancelled: true };
  }

  private async withPeople<T extends { userId: string }>(clinicId: string, shifts: T[]) {
    const users = await this.prisma.user.findMany({ where: { clinicId, id: { in: [...new Set(shifts.map((shift) => shift.userId))] } }, select: person });
    const byId = new Map(users.map((user) => [user.id, user]));
    return shifts.map((shift) => ({ ...shift, person: byId.get(shift.userId) ?? null }));
  }

  /** Who is on call right now, line by line, with a phone number to call. */
  async now(actorInput?: AuthenticatedActor, at = new Date()) {
    const actor = await this.staff(actorInput);
    const lines = await this.prisma.onCallLine.findMany({ where: { clinicId: actor.clinicId, active: true }, orderBy: { name: 'asc' } });
    const shifts = await this.prisma.onCallShift.findMany({ where: { clinicId: actor.clinicId, cancelledAt: null, startsAt: { lte: at }, endsAt: { gt: at } }, orderBy: { startsAt: 'asc' } });
    const enriched = await this.withPeople(actor.clinicId, shifts);
    return lines.map((line) => ({
      line: { id: line.id, name: line.name, kind: line.kind, kindLabel: LINE_KINDS[line.kind as keyof typeof LINE_KINDS] ?? line.kind },
      onCall: enriched.filter((shift) => shift.lineId === line.id).map((shift) => ({
        shiftId: shift.id, until: shift.endsAt, name: shift.person?.displayName ?? '—', role: shift.person?.primaryRole ?? null,
        specialty: shift.person?.specialty ?? null, phone: shift.contactPhone || shift.person?.phone || null,
      })),
    }));
  }

  async planning(query: { from?: string; to?: string }, actorInput?: AuthenticatedActor) {
    const actor = await this.staff(actorInput);
    const from = query.from ? new Date(query.from) : new Date();
    const to = query.to ? new Date(query.to) : new Date(from.getTime() + 7 * 86_400_000);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to <= from || to.getTime() - from.getTime() > 62 * 86_400_000) throw new BadRequestException('Période de planning invalide (62 jours au plus).');
    const shifts = await this.prisma.onCallShift.findMany({
      where: { clinicId: actor.clinicId, cancelledAt: null, startsAt: { lt: to }, endsAt: { gt: from } },
      include: { line: { select: { id: true, name: true, kind: true } } }, orderBy: { startsAt: 'asc' },
    });
    return this.withPeople(actor.clinicId, shifts);
  }

  /** Uncovered periods of every active line over the next days. */
  async gaps(days: number, actorInput?: AuthenticatedActor, now = new Date()) {
    const actor = await this.staff(actorInput);
    const horizon = new Date(now.getTime() + Math.min(Math.max(days, 1), 31) * 86_400_000);
    const lines = await this.prisma.onCallLine.findMany({ where: { clinicId: actor.clinicId, active: true }, orderBy: { name: 'asc' } });
    const shifts = await this.prisma.onCallShift.findMany({ where: { clinicId: actor.clinicId, cancelledAt: null, startsAt: { lt: horizon }, endsAt: { gt: now } }, select: { lineId: true, startsAt: true, endsAt: true } });
    return lines.map((line) => ({
      line: { id: line.id, name: line.name, kind: line.kind },
      gaps: coverageGaps(shifts.filter((shift) => shift.lineId === line.id).map((shift) => ({ start: shift.startsAt, end: shift.endsAt })), now, horizon)
        .filter((gap) => gap.end.getTime() - gap.start.getTime() >= 60_000),
    }));
  }

  /** On-call people of a clinic at a moment (for escalations), on-site first. */
  async onCallUserIds(clinicId: string, at = new Date(), client: Pick<PrismaService, 'onCallShift'> = this.prisma) {
    const shifts = await client.onCallShift.findMany({
      where: { clinicId, cancelledAt: null, startsAt: { lte: at }, endsAt: { gt: at }, line: { active: true } },
      select: { userId: true, line: { select: { kind: true } } },
    });
    const onSite = shifts.filter((shift) => shift.line.kind === 'GARDE').map((shift) => shift.userId);
    return { onSite: [...new Set(onSite)], all: [...new Set(shifts.map((shift) => shift.userId))] };
  }
}
