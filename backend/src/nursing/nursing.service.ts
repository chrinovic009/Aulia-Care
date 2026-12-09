import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { arrivalFilterFor } from './arrival-routing';
import { NursingServiceCode, Prisma, RoleSlug } from '@prisma/client';
import { AuthenticatedActor, ClinicContextService, OperationalClinicActor } from '../core/clinic-context.service';
import { clinicDate, clinicWallClockToUtc } from '../core/clinic-time';
import { CareRoundsService } from '../care-rounds/care-rounds.service';
import { EarlyWarningOutcome, EarlyWarningService } from '../early-warning/early-warning.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  ActValidationError,
  findAct,
  isNursingService,
  NURSING_FAMILIES,
  NURSING_SERVICES,
  nursingService,
  validateAct,
} from './nursing-catalogue';
import { activeServices } from './nursing-assignment';

export { activeServices } from './nursing-assignment';

/** Clinicians who may read the gestures recorded for a patient they treat. */
const PATIENT_READERS: RoleSlug[] = [RoleSlug.PHYSICIAN, RoleSlug.SURGEON, RoleSlug.ANESTHESIOLOGIST, RoleSlug.MIDWIFE, RoleSlug.MEDICAL_DIRECTOR];
const ADMINS: RoleSlug[] = [RoleSlug.ADMIN, RoleSlug.SUPER_ADMIN];
const BACKDATE_LIMIT_MS = 7 * 86_400_000;
const FUTURE_TOLERANCE_MS = 5 * 60_000;

export type AssignmentInput = {
  primaryService?: string | null;
  reinforcementService?: string | null;
  reinforcementUntil?: string | null;
  supervisedService?: string | null;
};

export type ActInput = {
  service?: string;
  actCode?: string;
  patientId?: string | null;
  subjectUserId?: string | null;
  performedAt?: string | null;
  values?: unknown;
};

export type ActQuery = { service?: string; actCode?: string; patientId?: string; limit?: number; before?: string };

const fullName = (person?: { firstName?: string | null; lastName?: string | null; middleName?: string | null } | null) =>
  person ? [person.firstName, person.middleName, person.lastName].filter(Boolean).join(' ').trim() || null : null;

const ageOf = (birth: Date | null | undefined, now: Date) => {
  if (!birth) return null;
  let age = now.getUTCFullYear() - birth.getUTCFullYear();
  const before = now.getUTCMonth() < birth.getUTCMonth() || (now.getUTCMonth() === birth.getUTCMonth() && now.getUTCDate() < birth.getUTCDate());
  if (before) age -= 1;
  return age >= 0 ? age : null;
};

const asService = (value: string | null | undefined, label: string): NursingServiceCode | null => {
  if (value === undefined || value === null || value === '') return null;
  if (!isNursingService(value)) throw new BadRequestException(`${label} inconnu.`);
  return value as NursingServiceCode;
};

const ACT_VIEW_SELECT = {
  id: true, service: true, actCode: true, values: true, computed: true, alert: true, alertReasons: true, performedAt: true, createdAt: true,
  patient: { select: { id: true, firstName: true, lastName: true, middleName: true } },
  subjectUser: { select: { id: true, firstName: true, lastName: true } },
  author: { select: { id: true, firstName: true, lastName: true } },
} satisfies Prisma.NursingActSelect;

type ActRow = Prisma.NursingActGetPayload<{ select: typeof ACT_VIEW_SELECT }>;

/** What the application shows of a recorded gesture. */
const toActView = (row: ActRow, actorId: string) => ({
  id: row.id,
  service: row.service,
  serviceLabel: nursingService(row.service).label,
  actCode: row.actCode,
  actLabel: findAct(row.service, row.actCode)?.label ?? row.actCode,
  values: row.values,
  computed: row.computed,
  alert: row.alert,
  alertReasons: row.alertReasons,
  performedAt: row.performedAt,
  patient: row.patient ? { id: row.patient.id, name: fullName(row.patient) } : null,
  subject: row.subjectUser ? { id: row.subjectUser.id, name: fullName(row.subjectUser) } : null,
  author: { id: row.author.id, name: fullName(row.author) },
  mine: row.author.id === actorId,
});

/**
 * Nursing services: the catalogue of gestures per service, the assignment of
 * each nurse (set by the administration) and the gestures recorded.
 */
@Injectable()
export class NursingService {
  private readonly logger = new Logger(NursingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly clinicContext: ClinicContextService,
    @Optional() private readonly careRounds?: CareRoundsService,
    @Optional() private readonly earlyWarning?: EarlyWarningService,
  ) {}

  catalogue() {
    return {
      families: Object.entries(NURSING_FAMILIES).map(([code, family]) => ({ code, ...family })),
      services: NURSING_SERVICES,
    };
  }

  private hasRole(actor: OperationalClinicActor, wanted: RoleSlug[]) {
    return wanted.some((role) => actor.primaryRole === role || actor.roles.includes(role));
  }

  private async assignmentOf(userId: string) {
    return this.prisma.nurseAssignment.findUnique({
      where: { userId },
      select: { primaryService: true, reinforcementService: true, reinforcementUntil: true, supervisedService: true, updatedAt: true },
    });
  }

  private async clinicDayStart(clinicId: string, now: Date) {
    const clinic = await this.prisma.clinic.findUnique({ where: { id: clinicId }, select: { timezone: true } });
    const timeZone = clinic?.timezone || 'Africa/Lubumbashi';
    return clinicWallClockToUtc(clinicDate(now, timeZone), 0, 0, timeZone);
  }

  /** The connected nurse's workspace: services, today's figures, latest gestures. */
  async workspace(actorInput?: AuthenticatedActor) {
    const actor = await this.clinicContext.requireOperationalActor(actorInput);
    const now = new Date();
    const assignment = await this.assignmentOf(actor.id);
    const services = activeServices(assignment, now);
    const codes = services.map((item) => item.code);
    const isDirector = codes.includes('NURSING_DIRECTOR');
    const dayStart = await this.clinicDayStart(actor.clinicId, now);
    const serviceFilter: Prisma.NursingActWhereInput = isDirector ? {} : { service: { in: codes } };

    const base = { clinicId: actor.clinicId, performedAt: { gte: dayStart } };
    const [mineToday, alertsToday, serviceToday, perService, hospitalized, waiting] = await Promise.all([
      this.prisma.nursingAct.count({ where: { ...base, authorId: actor.id } }),
      codes.length ? this.prisma.nursingAct.count({ where: { ...base, alert: true, ...serviceFilter } }) : Promise.resolve(0),
      codes.length ? this.prisma.nursingAct.count({ where: { ...base, ...serviceFilter } }) : Promise.resolve(0),
      codes.length
        ? this.prisma.nursingAct.groupBy({ by: ['service'], where: { ...base, ...serviceFilter }, _count: { _all: true } })
        : Promise.resolve([] as Array<{ service: NursingServiceCode; _count: { _all: number } }>),
      this.prisma.hospitalization.count({ where: { clinicId: actor.clinicId, deletedAt: null, status: { in: ['ADMITTED', 'TRANSFERRED'] }, dischargedAt: null } }),
      arrivalFilterFor(this.prisma as never, actor, now).then((filter) => this.prisma.patient.count({ where: { clinicId: actor.clinicId, deletedAt: null, workflowStatus: 'EN_ATTENTE_INFIRMERIE', ...filter } })),
    ]);

    const recent = codes.length ? await this.listActs(actor, { limit: 8 }) : [];

    return {
      assignment: assignment
        ? { ...assignment, reinforcementActive: services.some((item) => item.origin === 'REINFORCEMENT') }
        : null,
      services: services.map((item) => ({ ...item, label: nursingService(item.code).label, family: nursingService(item.code).family })),
      stats: {
        myActsToday: mineToday,
        serviceActsToday: serviceToday,
        alertsToday,
        hospitalized,
        waitingForNurse: waiting,
        byService: perService.map((row) => ({ service: row.service, count: row._count._all })),
      },
      recent,
    };
  }

  /** Patients to choose from: hospitalized, waiting for the nurse, or found by name. */
  async patients(search: string | undefined, actorInput?: AuthenticatedActor) {
    const actor = await this.clinicContext.requireOperationalActor(actorInput);
    const now = new Date();
    const term = (search ?? '').trim().slice(0, 60);
    const nameFilter: Prisma.PatientWhereInput | undefined = term
      ? {
          OR: term.split(/\s+/).filter(Boolean).slice(0, 3).map((part) => ({
            OR: [
              { firstName: { contains: part, mode: 'insensitive' as const } },
              { lastName: { contains: part, mode: 'insensitive' as const } },
              { middleName: { contains: part, mode: 'insensitive' as const } },
            ],
          })),
        }
      : undefined;

    const where: Prisma.PatientWhereInput = term
      ? { clinicId: actor.clinicId, deletedAt: null, ...nameFilter }
      : {
          clinicId: actor.clinicId,
          deletedAt: null,
          OR: [
            { workflowStatus: 'EN_ATTENTE_INFIRMERIE', ...(await arrivalFilterFor(this.prisma as never, actor, now)) },
            { hospitalizations: { some: { deletedAt: null, dischargedAt: null, status: { in: ['ADMITTED', 'TRANSFERRED'] } } } },
          ],
        };

    const rows = await this.prisma.patient.findMany({
      where,
      take: 40,
      orderBy: [{ updatedAt: 'desc' }],
      select: {
        id: true, firstName: true, lastName: true, middleName: true, gender: true, dateOfBirth: true, workflowStatus: true,
        hospitalizations: {
          where: { deletedAt: null, dischargedAt: null, status: { in: ['ADMITTED', 'TRANSFERRED'] } },
          orderBy: { admittedAt: 'desc' },
          take: 1,
          select: { id: true, bedNumber: true, admittedAt: true, admissionReason: true },
        },
      },
    });

    return rows.map((row) => {
      const stay = row.hospitalizations[0];
      return {
        id: row.id,
        name: fullName(row),
        gender: row.gender,
        age: ageOf(row.dateOfBirth, now),
        workflowStatus: row.workflowStatus,
        hospitalized: Boolean(stay),
        hospitalizationId: stay?.id ?? null,
        bed: stay?.bedNumber ?? null,
        admittedAt: stay?.admittedAt ?? null,
        reason: stay?.admissionReason ?? null,
      };
    });
  }

  /** Nurses of the establishment with their service (team views, staff evaluation). */
  async team(actorInput?: AuthenticatedActor) {
    const actor = await this.clinicContext.requireOperationalActor(actorInput);
    const users = await this.prisma.user.findMany({
      where: { clinicId: actor.clinicId, deletedAt: null, status: 'ACTIVE', OR: [{ primaryRole: RoleSlug.NURSE }, { roles: { some: { active: true, role: { slug: RoleSlug.NURSE } } } }] },
      orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
      take: 500,
      select: {
        id: true, firstName: true, lastName: true, displayName: true, profilePhotoUrl: true,
        nurseAssignment: { select: { primaryService: true, reinforcementService: true, reinforcementUntil: true, supervisedService: true, updatedAt: true } },
      },
    });
    const now = new Date();
    return users.map((user) => ({
      id: user.id,
      name: fullName(user) || user.displayName,
      photo: user.profilePhotoUrl,
      assignment: user.nurseAssignment,
      services: activeServices(user.nurseAssignment, now),
    }));
  }

  /** Services whose gestures the actor may read. `null` means every service. */
  private async readableServices(actor: OperationalClinicActor): Promise<NursingServiceCode[] | null> {
    if (this.hasRole(actor, ADMINS)) return null;
    const services = activeServices(await this.assignmentOf(actor.id)).map((item) => item.code);
    if (services.includes('NURSING_DIRECTOR')) return null;
    return services;
  }

  async acts(query: ActQuery, actorInput?: AuthenticatedActor) {
    const actor = await this.clinicContext.requireOperationalActor(actorInput);
    return this.listActs(actor, query);
  }

  private async listActs(actor: OperationalClinicActor, query: ActQuery) {
    const readable = await this.readableServices(actor);
    const requested = query.service ? asService(query.service, 'Service') : null;
    const where: Prisma.NursingActWhereInput = { clinicId: actor.clinicId };

    if (query.patientId && readable !== null && this.hasRole(actor, PATIENT_READERS)) {
      // A treating clinician reads every gesture recorded for the patient.
      where.patientId = query.patientId;
      if (requested) where.service = requested;
    } else {
      if (readable !== null) {
        if (!readable.length) throw new ForbiddenException('Aucun service infirmier ne vous est attribué.');
        if (requested && !readable.includes(requested)) throw new ForbiddenException('Ce service ne fait pas partie de vos affectations.');
        where.service = requested ?? { in: readable };
      } else if (requested) {
        where.service = requested;
      }
      if (query.patientId) where.patientId = query.patientId;
    }
    if (query.actCode) where.actCode = String(query.actCode).slice(0, 60);
    if (query.before) {
      const before = new Date(query.before);
      if (!Number.isNaN(before.getTime())) where.performedAt = { lt: before };
    }

    const limit = Math.min(Math.max(Number(query.limit) || 20, 1), 100);
    const rows = await this.prisma.nursingAct.findMany({ where, orderBy: { performedAt: 'desc' }, take: limit, select: ACT_VIEW_SELECT });
    return rows.map((row) => toActView(row, actor.id));
  }

  /** Records a gesture: the service must be one of the nurse's active services. */
  async record(input: ActInput, actorInput?: AuthenticatedActor, options: { pathway?: 'antenatal' } = {}) {
    const actor = await this.clinicContext.requireOperationalActor(actorInput);
    if (!this.hasRole(actor, [RoleSlug.NURSE])) throw new ForbiddenException('Seuls les infirmiers enregistrent des gestes infirmiers.');

    const service = asService(input.service, 'Service');
    if (!service) throw new BadRequestException('Service obligatoire.');
    const act = findAct(service, String(input.actCode ?? ''));
    if (!act) throw new BadRequestException('Ce geste n’existe pas dans ce service.');
    if (act.flow === 'antenatal' && !options.pathway) {
      throw new BadRequestException('La consultation prénatale s’enregistre depuis la file CPN : la réception ouvre la visite, l’infirmier de la maternité la réalise.');
    }

    const now = new Date();
    const active = activeServices(await this.assignmentOf(actor.id), now);
    if (!active.some((item) => item.code === service)) {
      throw new ForbiddenException('Ce geste appartient à un service qui ne vous est pas attribué.');
    }

    let performedAt = now;
    if (input.performedAt) {
      performedAt = new Date(input.performedAt);
      if (Number.isNaN(performedAt.getTime())) throw new BadRequestException('Heure du geste invalide.');
      if (performedAt.getTime() > now.getTime() + FUTURE_TOLERANCE_MS) throw new BadRequestException('Un geste ne peut pas être daté dans le futur.');
      if (performedAt.getTime() < now.getTime() - BACKDATE_LIMIT_MS) throw new BadRequestException('Un geste ne peut pas être enregistré plus de 7 jours après.');
    }

    let patientId: string | null = null;
    let subjectUserId: string | null = null;
    if (act.subject === 'patient') {
      if (!input.patientId) throw new BadRequestException('Choisissez le patient concerné.');
      const patient = await this.prisma.patient.findFirst({ where: { id: String(input.patientId), clinicId: actor.clinicId, deletedAt: null }, select: { id: true } });
      if (!patient) throw new NotFoundException('Patient introuvable dans cet établissement.');
      patientId = patient.id;
    } else if (act.subject === 'staff') {
      if (!input.subjectUserId) throw new BadRequestException('Choisissez l’infirmier évalué.');
      if (input.subjectUserId === actor.id) throw new BadRequestException('On ne peut pas évaluer ses propres compétences.');
      const subject = await this.prisma.user.findFirst({
        where: { id: String(input.subjectUserId), clinicId: actor.clinicId, deletedAt: null },
        select: { id: true, nurseAssignment: { select: { primaryService: true } } },
      });
      if (!subject) throw new NotFoundException('Infirmier introuvable dans cet établissement.');
      if (service === 'HEAD_NURSE') {
        const led = active.find((item) => item.origin === 'SUPERVISED')?.code;
        if (!led || subject.nurseAssignment?.primaryService !== led) {
          throw new ForbiddenException('Un chef de service évalue les infirmiers du service qu’il dirige.');
        }
      }
      subjectUserId = subject.id;
    }

    let validation;
    try {
      validation = validateAct(act, input.values);
    } catch (error) {
      if (error instanceof ActValidationError) throw new BadRequestException(error.errors.join(' '));
      throw error;
    }

    // The gesture and its early warning score are one record: a vital-signs set is never saved unscored.
    const { created, earlyWarning } = await this.prisma.$transaction(async (tx) => {
      const row = await tx.nursingAct.create({
        data: {
          clinicId: actor.clinicId,
          service,
          actCode: act.code,
          patientId,
          subjectUserId,
          authorId: actor.id,
          values: validation.values as Prisma.InputJsonValue,
          computed: validation.computed,
          alert: validation.alerts.length > 0,
          alertReasons: validation.alerts,
          performedAt,
        },
        select: ACT_VIEW_SELECT,
      });
      const score: EarlyWarningOutcome | null = patientId && this.earlyWarning
        ? await this.earlyWarning.scoreActInTx(tx, { clinicId: actor.clinicId, patientId, actId: row.id, fieldKeys: act.fields.map((field) => field.key), values: validation.values as Record<string, unknown>, performedAt, authorId: actor.id })
        : null;
      return { created: row, earlyWarning: score };
    });
    if (earlyWarning?.computed && earlyWarning.escalate) {
      await this.earlyWarning?.escalate(earlyWarning.id).catch((error: unknown) => this.logger.error(`Escalade NEWS2 non envoyée : ${(error as Error).message}`));
    }
    // The gesture attests its round, starts the emergency reassessment or ends a watch.
    if (patientId) {
      await this.careRounds?.onActRecorded({ clinicId: actor.clinicId, patientId, service, actCode: act.code, values: validation.values as Record<string, unknown>, actId: created.id, authorId: actor.id, performedAt })
        .catch((error: unknown) => this.logger.warn(`Tournées non mises à jour : ${(error as Error).message}`));
    }
    return { ...toActView(created, actor.id), earlyWarning };
  }

  /* ----- Administration --------------------------------------------------- */

  private async requireAdmin(actorInput?: AuthenticatedActor) {
    const actor = await this.clinicContext.requireOperationalActor(actorInput);
    if (!this.hasRole(actor, ADMINS)) throw new ForbiddenException('Affectations réservées à l’administration.');
    return actor;
  }

  async assignments(actorInput?: AuthenticatedActor) {
    await this.requireAdmin(actorInput);
    return this.team(actorInput);
  }

  async assign(userId: string, input: AssignmentInput, actorInput?: AuthenticatedActor) {
    const actor = await this.requireAdmin(actorInput);
    const nurse = await this.prisma.user.findFirst({
      where: { id: userId, clinicId: actor.clinicId, deletedAt: null },
      select: { id: true, primaryRole: true, roles: { where: { active: true }, select: { role: { select: { slug: true } } } } },
    });
    if (!nurse) throw new NotFoundException('Employé introuvable dans cet établissement.');
    const isNurse = nurse.primaryRole === RoleSlug.NURSE || nurse.roles.some((item) => item.role.slug === RoleSlug.NURSE);
    if (!isNurse) throw new BadRequestException('Seul un infirmier reçoit un service infirmier.');

    const primaryService = asService(input.primaryService, 'Service principal');
    if (!primaryService) {
      await this.prisma.nurseAssignment.deleteMany({ where: { userId: nurse.id, clinicId: actor.clinicId } });
      return { userId: nurse.id, assignment: null };
    }
    const reinforcementService = asService(input.reinforcementService, 'Service de renfort');
    let reinforcementUntil: Date | null = null;
    if (reinforcementService) {
      if (reinforcementService === primaryService) throw new BadRequestException('Le renfort doit être un autre service que le service principal.');
      if (!input.reinforcementUntil) throw new BadRequestException('Indiquez jusqu’à quand dure le renfort.');
      reinforcementUntil = new Date(input.reinforcementUntil);
      if (Number.isNaN(reinforcementUntil.getTime()) || reinforcementUntil.getTime() <= Date.now()) {
        throw new BadRequestException('La fin du renfort doit être dans le futur.');
      }
      if (reinforcementUntil.getTime() > Date.now() + 92 * 86_400_000) throw new BadRequestException('Un renfort dure au plus trois mois ; au-delà, changez le service principal.');
    }
    const supervisedService = primaryService === 'HEAD_NURSE' ? asService(input.supervisedService, 'Service dirigé') : null;
    if (primaryService === 'HEAD_NURSE' && !supervisedService) throw new BadRequestException('Indiquez le service que dirige ce chef de service.');
    if (supervisedService && nursingService(supervisedService).family === 'MANAGEMENT') {
      throw new BadRequestException('Un chef de service dirige un service de soins.');
    }

    const data = { primaryService, reinforcementService, reinforcementUntil, supervisedService, updatedById: actor.id };
    const assignment = await this.prisma.nurseAssignment.upsert({
      where: { userId: nurse.id },
      create: { clinicId: actor.clinicId, userId: nurse.id, ...data },
      update: data,
      select: { primaryService: true, reinforcementService: true, reinforcementUntil: true, supervisedService: true, updatedAt: true },
    });
    return { userId: nurse.id, assignment, services: activeServices(assignment) };
  }
}
