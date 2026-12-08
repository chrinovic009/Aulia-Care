import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { NursingServiceCode, Prisma, RoleSlug } from '@prisma/client';
import { AuthenticatedActor, ClinicContextService, OperationalClinicActor } from '../core/clinic-context.service';
import { NotificationsService } from '../notifications/notifications.service';
import { activeServices } from '../nursing/nursing-assignment';
import { findAct, isNursingService, nursingService } from '../nursing/nursing-catalogue';
import { PrismaService } from '../prisma/prisma.service';
import {
  assertInterval, ENDING_ACTS, isOccurrence, occurrenceAttestedBy, occurrences, roundState, TRIAGE_REASSESSMENT_MINUTES, WATCHABLE_ACTS,
} from './care-schedule';

const PHYSICIANS: RoleSlug[] = [RoleSlug.PHYSICIAN, RoleSlug.SURGEON, RoleSlug.ANESTHESIOLOGIST, RoleSlug.MEDICAL_DIRECTOR];
const NURSES: RoleSlug[] = [RoleSlug.NURSE, RoleSlug.MIDWIFE];
const MANAGERS: RoleSlug[] = [RoleSlug.ADMIN, RoleSlug.SUPER_ADMIN];
const HOUR = 3_600_000;

const SCHEDULE_SELECT = {
  id: true, clinicId: true, patientId: true, hospitalizationId: true, service: true, actService: true, actCode: true, title: true, instructions: true,
  intervalMinutes: true, startsAt: true, endsAt: true, source: true, stoppedAt: true, stopReason: true, createdAt: true,
  patient: { select: { firstName: true, middleName: true, lastName: true } },
} satisfies Prisma.CareScheduleSelect;
type ScheduleRow = Prisma.CareScheduleGetPayload<{ select: typeof SCHEDULE_SELECT }>;

const fullName = (person?: { firstName?: string | null; middleName?: string | null; lastName?: string | null } | null) =>
  person ? [person.firstName, person.middleName, person.lastName].filter(Boolean).join(' ').trim() || 'Patient' : 'Patient';

/** Where the round takes place, for the nurse's list. */
export type RoundPlace = { room: string; bed: string | null; service: string | null; canWrite: boolean; reason: string };

export type ActRecorded = { clinicId: string; patientId: string | null; service: NursingServiceCode; actCode: string; values: Record<string, unknown>; actId: string; authorId: string; performedAt: Date };

/**
 * Recurring rounds of care: the care plan the physician sets for a hospitalized
 * patient (vital signs every 4 h…), the watches a nurse starts (labour every
 * 30 min…) and the emergency reassessment set by the triage level. Each due
 * round shows in the nurses' rounds and is attested once (done, problem,
 * not done); recording the gesture of a watch attests its round.
 */
@Injectable()
export class CareRoundsService {
  private readonly logger = new Logger(CareRoundsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly clinicContext: ClinicContextService,
    @Optional() private readonly notifications?: NotificationsService,
  ) {}

  private has(actor: OperationalClinicActor, roles: RoleSlug[]) {
    return roles.some((role) => actor.primaryRole === role || actor.roles.includes(role));
  }

  private invalid(error: unknown): never {
    if (error instanceof RangeError) throw new BadRequestException(error.message);
    throw error;
  }

  private async nurseServices(actor: OperationalClinicActor) {
    const assignment = await this.prisma.nurseAssignment.findUnique({ where: { userId: actor.id }, select: { primaryService: true, reinforcementService: true, reinforcementUntil: true, supervisedService: true } });
    const codes = activeServices(assignment).map((item) => item.code as NursingServiceCode);
    if (this.has(actor, [RoleSlug.MIDWIFE]) && !codes.includes('MATERNITY')) codes.push('MATERNITY');
    return codes;
  }

  private async requireStay(actor: OperationalClinicActor, hospitalizationId: string) {
    const stay = await this.prisma.hospitalization.findFirst({
      where: { id: hospitalizationId, clinicId: actor.clinicId, deletedAt: null },
      select: { id: true, patientId: true, physicianId: true, status: true, nurseInChargeId: true },
    });
    if (!stay) throw new NotFoundException('Hospitalisation introuvable.');
    return stay;
  }

  /* ----- Care plan of a stay (physician) -------------------------------- */

  async createForStay(hospitalizationId: string, input: { title?: string; instructions?: string; intervalMinutes?: number; startsAt?: string; endsAt?: string | null }, actorInput?: AuthenticatedActor) {
    const actor = await this.clinicContext.requireOperationalActor(actorInput);
    if (!this.has(actor, PHYSICIANS)) throw new ForbiddenException('Le plan de soins est prescrit par le médecin.');
    const stay = await this.requireStay(actor, hospitalizationId);
    if (stay.physicianId !== actor.id) throw new ForbiddenException('Seul le médecin responsable du séjour planifie ses soins.');
    if (!['ADMITTED', 'TRANSFERRED'].includes(stay.status)) throw new BadRequestException('Ce séjour est terminé.');
    const title = String(input.title ?? '').trim().replace(/\s+/g, ' ');
    if (title.length < 2 || title.length > 120) throw new BadRequestException('Indiquez le soin à faire (120 caractères au plus).');
    const instructions = String(input.instructions ?? '').trim().slice(0, 1000) || null;
    const interval = Number(input.intervalMinutes);
    try { assertInterval(interval); } catch (error) { this.invalid(error); }
    const now = new Date();
    const startsAt = input.startsAt ? new Date(input.startsAt) : now;
    if (Number.isNaN(startsAt.getTime()) || startsAt.getTime() < now.getTime() - HOUR || startsAt.getTime() > now.getTime() + 7 * 24 * HOUR) {
      throw new BadRequestException('Le premier soin doit être prévu entre maintenant et les 7 prochains jours.');
    }
    const endsAt = input.endsAt ? new Date(input.endsAt) : null;
    if (endsAt && (Number.isNaN(endsAt.getTime()) || endsAt <= startsAt)) throw new BadRequestException('La fin doit être après le premier soin.');
    return this.prisma.careSchedule.create({
      data: { clinicId: actor.clinicId, patientId: stay.patientId, hospitalizationId: stay.id, title, instructions, intervalMinutes: interval, startsAt, endsAt, source: 'PHYSICIAN', createdById: actor.id },
      select: SCHEDULE_SELECT,
    });
  }

  /** The stay's rounds with their last attestations, for the physician and the nurses. */
  async stayPlan(hospitalizationId: string, actorInput?: AuthenticatedActor) {
    const actor = await this.clinicContext.requireOperationalActor(actorInput);
    await this.requireStay(actor, hospitalizationId);
    const schedules = await this.prisma.careSchedule.findMany({ where: { clinicId: actor.clinicId, hospitalizationId }, orderBy: [{ stoppedAt: 'asc' }, { createdAt: 'desc' }], select: SCHEDULE_SELECT, take: 100 });
    return this.withRecords(schedules, new Date());
  }

  private async withRecords(schedules: ScheduleRow[], now: Date) {
    const records = schedules.length
      ? await this.prisma.careRoundRecord.findMany({ where: { scheduleId: { in: schedules.map((item) => item.id) } }, orderBy: { dueAt: 'desc' }, take: 500, select: { scheduleId: true, dueAt: true, status: true, note: true, performedAt: true, performedById: true } })
      : [];
    const authors = [...new Set(records.map((record) => record.performedById))];
    const people = authors.length ? await this.prisma.user.findMany({ where: { id: { in: authors } }, select: { id: true, firstName: true, lastName: true, displayName: true } }) : [];
    const names = new Map(people.map((person) => [person.id, [person.firstName, person.lastName].filter(Boolean).join(' ') || person.displayName || '—']));
    return schedules.map((schedule) => {
      const own = records.filter((record) => record.scheduleId === schedule.id);
      const done = new Set(own.map((record) => record.dueAt.getTime()));
      const upcoming = occurrences(schedule, new Date(now.getTime() - 12 * HOUR), new Date(now.getTime() + 24 * HOUR), 200);
      const next = upcoming.find((date) => !done.has(date.getTime()) && date.getTime() >= now.getTime()) ?? null;
      const late = upcoming.filter((date) => !done.has(date.getTime()) && roundState(date, now, schedule.intervalMinutes) === 'OVERDUE').length;
      return {
        ...schedule,
        patientName: fullName(schedule.patient),
        active: !schedule.stoppedAt && (!schedule.endsAt || schedule.endsAt > now),
        nextDueAt: next,
        late,
        records: own.slice(0, 6).map((record) => ({ dueAt: record.dueAt, status: record.status, note: record.note, performedAt: record.performedAt, by: names.get(record.performedById) ?? '—' })),
      };
    });
  }

  async stop(id: string, reason: string | undefined, actorInput?: AuthenticatedActor) {
    const actor = await this.clinicContext.requireOperationalActor(actorInput);
    const schedule = await this.prisma.careSchedule.findFirst({ where: { id, clinicId: actor.clinicId }, select: { id: true, hospitalizationId: true, service: true, stoppedAt: true, hospitalization: { select: { physicianId: true } } } });
    if (!schedule) throw new NotFoundException('Programme de soins introuvable.');
    if (schedule.stoppedAt) return { id: schedule.id, stopped: true };
    const allowed = this.has(actor, MANAGERS)
      || (schedule.hospitalizationId ? schedule.hospitalization?.physicianId === actor.id : schedule.service !== null && this.has(actor, NURSES) && (await this.nurseServices(actor)).includes(schedule.service));
    if (!allowed) throw new ForbiddenException(schedule.hospitalizationId ? 'Seul le médecin responsable du séjour arrête un soin prescrit.' : 'Seuls les infirmiers du service arrêtent cette surveillance.');
    await this.prisma.careSchedule.update({ where: { id: schedule.id }, data: { stoppedAt: new Date(), stoppedById: actor.id, stopReason: String(reason ?? '').trim().slice(0, 300) || null } });
    return { id: schedule.id, stopped: true };
  }

  /* ----- Watches started by the nurses ---------------------------------- */

  async startWatch(input: { patientId?: string; service?: string; actCode?: string; intervalMinutes?: number }, actorInput?: AuthenticatedActor) {
    const actor = await this.clinicContext.requireOperationalActor(actorInput);
    if (!this.has(actor, NURSES)) throw new ForbiddenException('Une surveillance est programmée par un infirmier du service.');
    const service = String(input.service ?? '');
    if (!isNursingService(service)) throw new BadRequestException('Service inconnu.');
    if (!(await this.nurseServices(actor)).includes(service as NursingServiceCode)) throw new ForbiddenException('Ce service ne vous est pas attribué.');
    const act = findAct(service as NursingServiceCode, String(input.actCode ?? ''));
    if (!act || !(act.code in WATCHABLE_ACTS)) throw new BadRequestException('Ce geste ne se programme pas en surveillance.');
    const interval = Number(input.intervalMinutes ?? WATCHABLE_ACTS[act.code]);
    try { assertInterval(interval); } catch (error) { this.invalid(error); }
    const patient = await this.prisma.patient.findFirst({ where: { id: String(input.patientId ?? ''), clinicId: actor.clinicId, deletedAt: null }, select: { id: true } });
    if (!patient) throw new NotFoundException('Patient introuvable dans cet établissement.');
    const stay = await this.prisma.hospitalization.findFirst({ where: { patientId: patient.id, clinicId: actor.clinicId, status: { in: ['ADMITTED', 'TRANSFERRED'] }, deletedAt: null }, select: { id: true } });
    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
      await tx.careSchedule.updateMany({ where: { clinicId: actor.clinicId, patientId: patient.id, actCode: act.code, stoppedAt: null }, data: { stoppedAt: now, stoppedById: actor.id, stopReason: 'Remplacée par une nouvelle surveillance' } });
      return tx.careSchedule.create({
        data: {
          clinicId: actor.clinicId, patientId: patient.id, hospitalizationId: stay?.id ?? null, service: service as NursingServiceCode, actService: service as NursingServiceCode, actCode: act.code,
          title: act.label, intervalMinutes: interval, startsAt: new Date(now.getTime() + interval * 60_000), source: 'NURSE', createdById: actor.id,
        },
        select: SCHEDULE_SELECT,
      });
    });
  }

  /** Active watches of one service, for its nurses' workspace. */
  async watches(service: string, actorInput?: AuthenticatedActor) {
    const actor = await this.clinicContext.requireOperationalActor(actorInput);
    if (!isNursingService(service)) throw new BadRequestException('Service inconnu.');
    if (!this.has(actor, [...NURSES, ...MANAGERS])) throw new ForbiddenException('Réservé aux infirmiers.');
    const now = new Date();
    const schedules = await this.prisma.careSchedule.findMany({
      where: { clinicId: actor.clinicId, service: service as NursingServiceCode, stoppedAt: null, OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
      orderBy: { startsAt: 'asc' }, select: SCHEDULE_SELECT, take: 100,
    });
    return this.withRecords(schedules, now);
  }

  /* ----- The nurses' rounds --------------------------------------------- */

  private roundsOf(schedules: ScheduleRow[], records: Array<{ scheduleId: string; dueAt: Date; status: 'DONE' | 'PROBLEM' | 'MISSED'; note: string | null; performedAt: Date }>, place: (schedule: ScheduleRow) => RoundPlace, now: Date) {
    const byKey = new Map(records.map((record) => [`${record.scheduleId}:${record.dueAt.getTime()}`, record]));
    return schedules.flatMap((schedule) => occurrences(schedule, new Date(now.getTime() - 12 * HOUR), new Date(now.getTime() + 12 * HOUR), 48).map((dueAt) => {
      const record = byKey.get(`${schedule.id}:${dueAt.getTime()}`);
      const state = roundState(dueAt, now, schedule.intervalMinutes, record?.status ?? null);
      const where = place(schedule);
      return {
        id: `round:${schedule.id}:${dueAt.toISOString()}`,
        origin: 'round' as const,
        scheduleId: schedule.id,
        dueAt,
        hospitalizationId: schedule.hospitalizationId,
        patientId: schedule.patientId,
        scheduledAt: dueAt,
        patient: fullName(schedule.patient),
        room: where.room,
        bed: where.bed,
        title: `${schedule.title} · toutes les ${schedule.intervalMinutes >= 60 ? `${schedule.intervalMinutes / 60} h` : `${schedule.intervalMinutes} min`}`,
        instructions: schedule.instructions,
        priority: schedule.source === 'TRIAGE' && schedule.intervalMinutes <= 15 ? 'HIGH' as const : 'NORMAL' as const,
        status: state === 'DONE' ? 'COMPLETED' : state === 'PROBLEM' ? 'ESCALATED' : state,
        completedAt: record?.performedAt ?? null,
        escalationReason: record?.status === 'PROBLEM' ? record.note : null,
        updatedAt: record?.performedAt ?? schedule.createdAt,
        service: where.service,
        act: schedule.actService && schedule.actCode ? { service: schedule.actService, code: schedule.actCode } : null,
        access: { canWrite: where.canWrite, mode: where.canWrite ? 'ASSIGNED' : 'READ_ONLY', reason: where.reason },
      };
    }));
  }

  private async recordsFor(schedules: ScheduleRow[], now: Date) {
    if (!schedules.length) return [];
    return this.prisma.careRoundRecord.findMany({
      where: { scheduleId: { in: schedules.map((item) => item.id) }, dueAt: { gte: new Date(now.getTime() - 13 * HOUR), lte: new Date(now.getTime() + 13 * HOUR) } },
      select: { scheduleId: true, dueAt: true, status: true, note: true, performedAt: true },
    });
  }

  /** Rounds of the stays a nurse follows (called with the stays she or he can see). */
  async roundsForStays(stays: Array<{ id: string; room: string; bed: string | null; service: string | null; canWrite: boolean; reason: string }>) {
    if (!stays.length) return [];
    const now = new Date();
    const schedules = await this.prisma.careSchedule.findMany({ where: { hospitalizationId: { in: stays.map((stay) => stay.id) }, service: null }, select: SCHEDULE_SELECT });
    const byStay = new Map(stays.map((stay) => [stay.id, stay]));
    return this.roundsOf(schedules, await this.recordsFor(schedules, now), (schedule) => {
      const stay = byStay.get(schedule.hospitalizationId as string);
      return { room: stay?.room ?? 'Non assignée', bed: stay?.bed ?? null, service: stay?.service ?? null, canWrite: stay?.canWrite ?? false, reason: stay?.reason ?? '' };
    }, now);
  }

  /** Rounds of the watches of the nurse's services (labour watch, emergency reassessment…). */
  async myServiceRounds(actorInput?: AuthenticatedActor) {
    const actor = await this.clinicContext.requireOperationalActor(actorInput);
    if (!this.has(actor, NURSES)) return [];
    const services = await this.nurseServices(actor);
    if (!services.length) return [];
    const now = new Date();
    const schedules = await this.prisma.careSchedule.findMany({
      where: { clinicId: actor.clinicId, service: { in: services }, OR: [{ stoppedAt: null }, { stoppedAt: { gt: new Date(now.getTime() - 12 * HOUR) } }] },
      select: SCHEDULE_SELECT, take: 300,
    });
    return this.roundsOf(schedules, await this.recordsFor(schedules, now), (schedule) => ({
      room: schedule.service ? nursingService(schedule.service).label : '—', bed: null, service: schedule.service ? nursingService(schedule.service).label : null, canWrite: true, reason: '',
    }), now);
  }

  async record(scheduleId: string, input: { dueAt?: string; status?: string; note?: string; escalate?: boolean }, actorInput?: AuthenticatedActor) {
    const actor = await this.clinicContext.requireOperationalActor(actorInput);
    if (!this.has(actor, NURSES)) throw new ForbiddenException('Les tournées sont attestées par les infirmiers.');
    const schedule = await this.prisma.careSchedule.findFirst({
      where: { id: scheduleId, clinicId: actor.clinicId },
      select: { ...SCHEDULE_SELECT, hospitalization: { select: { physicianId: true, nurseInChargeId: true, nurseAssignments: { where: { releasedAt: null }, select: { nurseId: true } } } } },
    });
    if (!schedule) throw new NotFoundException('Programme de soins introuvable.');
    const services = await this.nurseServices(actor);
    const allowed = schedule.service
      ? services.includes(schedule.service)
      : schedule.hospitalization?.nurseInChargeId === actor.id || Boolean(schedule.hospitalization?.nurseAssignments.some((item) => item.nurseId === actor.id)) || services.some((code) => code === 'HEAD_NURSE' || code === 'NURSING_DIRECTOR');
    if (!allowed) throw new ForbiddenException(schedule.service ? 'Cette surveillance appartient à un autre service.' : 'Vous n’êtes pas affecté à ce séjour.');
    const dueAt = new Date(String(input.dueAt ?? ''));
    const now = new Date();
    if (Number.isNaN(dueAt.getTime()) || !isOccurrence(schedule, dueAt)) throw new BadRequestException('Cette échéance ne fait pas partie du programme.');
    if (dueAt.getTime() > now.getTime() + (schedule.intervalMinutes * 60_000) / 2) throw new BadRequestException('Cette tournée n’est pas encore due.');
    if (dueAt.getTime() < now.getTime() - 24 * HOUR) throw new BadRequestException('Une tournée de plus de 24 heures ne s’atteste plus.');
    const status = input.status === 'PROBLEM' || input.status === 'MISSED' ? input.status : 'DONE';
    const note = String(input.note ?? '').trim().slice(0, 2000) || null;
    if (status !== 'DONE' && !note) throw new BadRequestException('Expliquez le problème ou la raison du soin non fait.');
    try {
      await this.prisma.careRoundRecord.create({ data: { clinicId: actor.clinicId, scheduleId: schedule.id, dueAt, status, note, performedById: actor.id, performedAt: now } });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException('Cette tournée est déjà attestée.');
      throw error;
    }
    if (status !== 'DONE' && input.escalate && schedule.hospitalization?.physicianId) {
      await this.notifications?.createAndEmit({
        recipientId: schedule.hospitalization.physicianId, patientId: schedule.patientId, authorId: actor.id, type: 'ALERT', priority: 'HIGH',
        title: `Tournée : ${schedule.title}`, message: `${fullName(schedule.patient)} — ${note}`, relatedEntity: 'hospitalization', relatedId: schedule.hospitalizationId,
      }).catch((error: unknown) => this.logger.warn(`Alerte de tournée non envoyée : ${(error as Error).message}`));
    }
    return { scheduleId: schedule.id, dueAt, status };
  }

  /* ----- Gestures recorded in the nurse's workspace ---------------------- */

  /** A recorded gesture attests its round, starts the emergency reassessment, or ends a watch. */
  async onActRecorded(act: ActRecorded) {
    if (!act.patientId) return;
    const now = act.performedAt;
    if (act.service === 'EMERGENCY' && act.actCode === 'TRIAGE') {
      const level = String(act.values.level ?? '');
      const interval = TRIAGE_REASSESSMENT_MINUTES[level];
      await this.prisma.$transaction(async (tx) => {
        await tx.careSchedule.updateMany({ where: { clinicId: act.clinicId, patientId: act.patientId as string, actCode: 'TRIAGE', stoppedAt: null }, data: { stoppedAt: now, stoppedById: act.authorId, stopReason: 'Nouveau tri' } });
        if (!interval) return;
        await tx.careSchedule.create({
          data: {
            clinicId: act.clinicId, patientId: act.patientId as string, service: 'EMERGENCY', actService: 'EMERGENCY', actCode: 'TRIAGE', title: `Réévaluation (tri niveau ${level})`,
            instructions: 'Refaire le tri : constantes, état de conscience, douleur. Le rythme suit le nouveau niveau.',
            intervalMinutes: interval, startsAt: new Date(now.getTime() + interval * 60_000), endsAt: new Date(now.getTime() + 24 * HOUR), source: 'TRIAGE', createdById: act.authorId,
          },
        });
      });
      return;
    }
    const ending = ENDING_ACTS[act.actCode];
    if (ending && (!ending.when || ending.when(act.values))) {
      await this.prisma.careSchedule.updateMany({ where: { clinicId: act.clinicId, patientId: act.patientId, actCode: ending.actCode, stoppedAt: null }, data: { stoppedAt: now, stoppedById: act.authorId, stopReason: `Fin de surveillance : ${findAct(act.service, act.actCode)?.label ?? act.actCode}` } });
    }
    const watches = await this.prisma.careSchedule.findMany({ where: { clinicId: act.clinicId, patientId: act.patientId, actService: act.service, actCode: act.actCode, stoppedAt: null }, select: { id: true, startsAt: true, intervalMinutes: true, endsAt: true, stoppedAt: true } });
    for (const watch of watches) {
      const attested = await this.prisma.careRoundRecord.findMany({ where: { scheduleId: watch.id, dueAt: { gte: new Date(now.getTime() - 2 * watch.intervalMinutes * 60_000) } }, select: { dueAt: true } });
      const dueAt = occurrenceAttestedBy(watch, new Set(attested.map((item) => item.dueAt.getTime())), now);
      if (!dueAt) continue;
      await this.prisma.careRoundRecord.create({ data: { clinicId: act.clinicId, scheduleId: watch.id, dueAt, status: 'DONE', nursingActId: act.actId, performedById: act.authorId, performedAt: now } })
        .catch((error: unknown) => { if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) throw error; });
    }
  }
}
