import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, RoleSlug } from '@prisma/client';
import { chargeInvoiceToSubscription } from '../billing/subscription-coverage';
import { AuthenticatedActor, ClinicContextService, OperationalClinicActor } from '../core/clinic-context.service';
import { findAct } from '../nursing/nursing-catalogue';
import { activeServices } from '../nursing/nursing-assignment';
import { NursingService } from '../nursing/nursing.service';
import { PrismaService } from '../prisma/prisma.service';
import { StaffAvailabilityService } from '../staffing/staff-availability.service';
import {
  CPN_SLOTS,
  DAY_MS,
  expectedDelivery,
  gestationalWeeks,
  isFemale,
  planVisits,
  recommendations,
  slotOf,
  startOfDay,
} from './antenatal-calendar';
import { AntenatalCharge, antenatalCharge, AntenatalPricing, FREE_ANTENATAL } from './antenatal-pricing';

const RECEPTION: RoleSlug[] = [RoleSlug.RECEPTIONIST, RoleSlug.ADMIN, RoleSlug.SUPER_ADMIN];
const READERS: RoleSlug[] = [...RECEPTION, RoleSlug.NURSE, RoleSlug.MIDWIFE, RoleSlug.PHYSICIAN, RoleSlug.MEDICAL_DIRECTOR];

export { isFemale } from './antenatal-calendar';

const fullName = (person?: { firstName?: string | null; middleName?: string | null; lastName?: string | null } | null) =>
  person ? [person.firstName, person.middleName, person.lastName].filter(Boolean).join(' ').trim() || null : null;

const ageOf = (birth: Date | null | undefined, now: Date) => {
  if (!birth) return null;
  let age = now.getUTCFullYear() - birth.getUTCFullYear();
  if (now.getUTCMonth() < birth.getUTCMonth() || (now.getUTCMonth() === birth.getUTCMonth() && now.getUTCDate() < birth.getUTCDate())) age -= 1;
  return age >= 0 ? age : null;
};

export type OpenCareInput = { patientId?: string; lastMenstrualPeriod?: string | null; gestationalWeeks?: number | string | null; gravida?: number | string | null; parity?: number | string | null };

const CARE_INCLUDE = {
  patient: { select: { id: true, firstName: true, middleName: true, lastName: true, gender: true, dateOfBirth: true, phone: true } },
  visits: {
    orderBy: { number: 'asc' as const },
    select: {
      id: true, number: true, windowStart: true, windowEnd: true, status: true, arrivedAt: true, completedAt: true, gestationalWeeks: true, dangerSigns: true, referred: true, invoiceId: true,
      nurse: { select: { id: true, firstName: true, lastName: true } },
      nursingAct: { select: { id: true, values: true, alert: true, alertReasons: true, performedAt: true } },
    },
  },
} satisfies Prisma.AntenatalCareInclude;

type CareRow = Prisma.AntenatalCareGetPayload<{ include: typeof CARE_INCLUDE }>;
type InvoiceState = { id: string; status: string; totalAmount: Prisma.Decimal };

/**
 * Antenatal follow-up (CPN recentrée): the reception opens it for a woman and
 * records each arrival; the visit goes to the maternity nurses on duty, who
 * carry it out (measures, danger signs one by one, preventive care) on the
 * calendar of the four contacts.
 */
@Injectable()
export class AntenatalService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clinicContext: ClinicContextService,
    private readonly staffing: StaffAvailabilityService,
    private readonly nursing: NursingService,
  ) {}

  private has(actor: OperationalClinicActor, roles: RoleSlug[]) {
    return roles.some((role) => actor.primaryRole === role || actor.roles.includes(role));
  }

  private async actor(actorInput: AuthenticatedActor | undefined, roles: RoleSlug[], message: string) {
    const actor = await this.clinicContext.requireOperationalActor(actorInput);
    if (!this.has(actor, roles)) throw new ForbiddenException(message);
    return actor;
  }

  /** Maternity nurses on duty now: the CPN is never sent to an empty maternity. */
  async maternityNursesOnDuty(clinicId: string, now = new Date()) {
    const onDuty = await this.staffing.availableWithRole([RoleSlug.NURSE], clinicId, now);
    if (!onDuty.length) return [];
    const assignments = await this.prisma.nurseAssignment.findMany({
      where: { clinicId, userId: { in: onDuty } },
      select: { userId: true, primaryService: true, reinforcementService: true, reinforcementUntil: true, supervisedService: true },
    });
    return assignments.filter((row) => activeServices(row, now).some((item) => item.code === 'MATERNITY')).map((row) => row.userId);
  }

  async maternityStaffing(actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, READERS, 'Accès réservé au personnel.');
    const [nurses, pricing] = await Promise.all([this.maternityNursesOnDuty(actor.clinicId), this.pricing(actor.clinicId)]);
    return { onDuty: nurses.length, available: nurses.length > 0, pricing };
  }

  /** How the establishment bills the CPN (free until it says otherwise). */
  async pricing(clinicId: string): Promise<AntenatalPricing> {
    const row = await this.prisma.antenatalPricing.findUnique({ where: { clinicId }, select: { mode: true, amount: true } });
    return row ? { mode: row.mode, amount: Number(row.amount) } : FREE_ANTENATAL;
  }

  /** CPN invoice for the cashier (or the company subscription), at the price of the day. */
  private async bill(tx: Prisma.TransactionClient, actor: OperationalClinicActor, patientId: string, charge: AntenatalCharge, origin: string) {
    const invoice = await tx.invoice.create({
      data: { clinicId: actor.clinicId, patientId, issuedById: actor.id, type: 'SERVICE', status: 'PENDING', totalAmount: charge.amount, balanceDue: charge.amount, remarks: `${origin} - ${charge.label}` },
    });
    await tx.invoiceLine.create({ data: { invoiceId: invoice.id, label: charge.label, quantity: 1, unitPrice: charge.amount, totalAmount: charge.amount } });
    await chargeInvoiceToSubscription(tx, patientId, actor.clinicId, invoice.id, charge.label, charge.amount, null);
    return invoice.id;
  }

  private async requireMaternityOpen(clinicId: string) {
    if (!(await this.maternityNursesOnDuty(clinicId)).length) {
      throw new BadRequestException('Aucun infirmier de la maternité n’est en poste en ce moment (absents, en repos ou dans un autre shift) : la CPN ne peut pas être orientée.');
    }
  }

  /** Women of the establishment (for the reception), with their pregnancy follow-up. */
  async women(search: string | undefined, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, READERS, 'Accès réservé au personnel.');
    const term = (search ?? '').trim().slice(0, 60);
    const now = new Date();
    const patients = await this.prisma.patient.findMany({
      where: term
        ? { clinicId: actor.clinicId, deletedAt: null, OR: term.split(/\s+/).filter(Boolean).slice(0, 3).map((part) => ({ OR: [
            { firstName: { contains: part, mode: 'insensitive' as const } },
            { lastName: { contains: part, mode: 'insensitive' as const } },
            { middleName: { contains: part, mode: 'insensitive' as const } },
            { phone: { contains: part } },
          ] })) }
        : { clinicId: actor.clinicId, deletedAt: null, antenatalCares: { some: { status: 'ACTIVE' } } },
      take: 80,
      orderBy: { updatedAt: 'desc' },
      select: {
        id: true, firstName: true, middleName: true, lastName: true, gender: true, dateOfBirth: true, phone: true,
        antenatalCares: { where: { status: 'ACTIVE' }, take: 1, select: { id: true, lastMenstrualPeriod: true, expectedDeliveryDate: true, visits: { select: { number: true, status: true } } } },
      },
    });
    return patients.filter((patient) => isFemale(patient.gender)).slice(0, 40).map((patient) => {
      const care = patient.antenatalCares[0];
      return {
        id: patient.id,
        name: fullName(patient),
        age: ageOf(patient.dateOfBirth, now),
        phone: patient.phone,
        care: care ? {
          id: care.id,
          weeks: gestationalWeeks(care.lastMenstrualPeriod, now),
          expectedDeliveryDate: care.expectedDeliveryDate,
          visitsDone: care.visits.filter((visit) => visit.status === 'DONE').length,
          waiting: care.visits.some((visit) => visit.status === 'WAITING'),
        } : null,
      };
    });
  }

  private lmpFrom(input: OpenCareInput, now: Date) {
    if (input.lastMenstrualPeriod) {
      const lmp = new Date(input.lastMenstrualPeriod);
      if (Number.isNaN(lmp.getTime())) throw new BadRequestException('Date des dernières règles invalide.');
      const weeks = (now.getTime() - lmp.getTime()) / (7 * DAY_MS);
      if (weeks < 2 || weeks > 43) throw new BadRequestException('La date des dernières règles doit correspondre à une grossesse de 2 à 43 semaines.');
      return startOfDay(lmp);
    }
    const weeks = Number(input.gestationalWeeks);
    if (!Number.isFinite(weeks) || weeks < 2 || weeks > 43) throw new BadRequestException('Indiquez la date des dernières règles ou l’âge de la grossesse (2 à 43 semaines).');
    return startOfDay(new Date(now.getTime() - Math.round(weeks) * 7 * DAY_MS));
  }

  private count(value: number | string | null | undefined, label: string) {
    if (value === undefined || value === null || value === '') return null;
    const number = Number(value);
    if (!Number.isInteger(number) || number < 0 || number > 25) throw new BadRequestException(`${label} invalide.`);
    return number;
  }

  /** Reception: opens the follow-up of a pregnancy and sends the first visit to the maternity. */
  async open(input: OpenCareInput, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, RECEPTION, 'Le suivi CPN s’ouvre à la réception.');
    const patient = await this.prisma.patient.findFirst({ where: { id: String(input.patientId ?? ''), clinicId: actor.clinicId, deletedAt: null }, select: { id: true, gender: true } });
    if (!patient) throw new NotFoundException('Patiente introuvable dans cet établissement.');
    if (!isFemale(patient.gender)) throw new BadRequestException('La consultation prénatale concerne uniquement les femmes.');
    const now = new Date();
    const lastMenstrualPeriod = this.lmpFrom(input, now);
    const gravida = this.count(input.gravida, 'Gestité');
    const parity = this.count(input.parity, 'Parité');
    if (gravida !== null && parity !== null && parity >= gravida) throw new BadRequestException('La parité doit être inférieure à la gestité (grossesse en cours comprise).');
    await this.requireMaternityOpen(actor.clinicId);

    const plan = planVisits(lastMenstrualPeriod, now);
    const pricing = await this.pricing(actor.clinicId);
    try {
      const careId = await this.prisma.$transaction(async (tx) => {
        const care = await tx.antenatalCare.create({
          data: {
            clinicId: actor.clinicId,
            patientId: patient.id,
            lastMenstrualPeriod,
            expectedDeliveryDate: expectedDelivery(lastMenstrualPeriod),
            gravida,
            parity,
            registeredById: actor.id,
            visits: {
              create: plan.map((visit) => ({
                clinicId: actor.clinicId,
                number: visit.number,
                windowStart: visit.windowStart,
                windowEnd: visit.windowEnd,
                ...(visit.number === 1 ? { status: 'WAITING' as const, arrivedAt: now, arrivalRecordedById: actor.id } : {}),
              })),
            },
          },
          select: { id: true, visits: { where: { number: 1 }, select: { id: true } } },
        });
        // The first visit is today: billed now, per visit or as the pregnancy package.
        const charge = antenatalCharge(pricing, 'OPEN', 1);
        if (charge) {
          const invoiceId = await this.bill(tx, actor, patient.id, charge, `AntenatalCare:${care.id}`);
          if (pricing.mode === 'PER_PREGNANCY') await tx.antenatalCare.update({ where: { id: care.id }, data: { invoiceId } });
          else if (care.visits[0]) await tx.antenatalVisit.update({ where: { id: care.visits[0].id }, data: { invoiceId } });
        }
        return care.id;
      });
      return this.care(careId, actorInput);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('Cette patiente a déjà un suivi de grossesse en cours : enregistrez simplement son arrivée.');
      }
      throw error;
    }
  }

  /** Reception: the woman comes back for her next contact. */
  async arrival(careId: string, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, RECEPTION, 'L’arrivée CPN s’enregistre à la réception.');
    const care = await this.prisma.antenatalCare.findFirst({ where: { id: careId, clinicId: actor.clinicId }, include: CARE_INCLUDE });
    if (!care) throw new NotFoundException('Suivi de grossesse introuvable.');
    if (care.status !== 'ACTIVE') throw new BadRequestException('Ce suivi de grossesse est clôturé.');
    if (care.visits.some((visit) => visit.status === 'WAITING')) throw new ConflictException('Une visite CPN de cette patiente attend déjà la maternité.');
    await this.requireMaternityOpen(actor.clinicId);
    const now = new Date();
    const pricing = await this.pricing(actor.clinicId);
    const next = care.visits.find((visit) => visit.status === 'PLANNED');
    await this.prisma.$transaction(async (tx) => {
      let visit: { id: string; number: number };
      if (next) {
        const moved = await tx.antenatalVisit.updateMany({ where: { id: next.id, status: 'PLANNED' }, data: { status: 'WAITING', arrivedAt: now, arrivalRecordedById: actor.id } });
        if (!moved.count) throw new ConflictException('L’arrivée de cette patiente vient d’être enregistrée.');
        visit = next;
      } else {
        // The four contacts are done: an extra visit until delivery.
        const number = (care.visits.at(-1)?.number ?? 0) + 1;
        visit = await tx.antenatalVisit.create({
          data: { clinicId: actor.clinicId, careId: care.id, number, windowStart: startOfDay(now), windowEnd: new Date(startOfDay(now).getTime() + DAY_MS - 1), status: 'WAITING', arrivedAt: now, arrivalRecordedById: actor.id },
          select: { id: true, number: true },
        });
      }
      const charge = antenatalCharge(pricing, 'ARRIVAL', visit.number);
      if (charge) {
        const invoiceId = await this.bill(tx, actor, care.patientId, charge, `AntenatalVisit:${visit.id}`);
        await tx.antenatalVisit.update({ where: { id: visit.id }, data: { invoiceId } });
      }
    });
    return this.care(care.id, actorInput);
  }

  /** The follow-up with its calendar, for the reception, the maternity and the physicians. */
  async care(careId: string, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, READERS, 'Accès réservé au personnel.');
    const care = await this.prisma.antenatalCare.findFirst({ where: { id: careId, clinicId: actor.clinicId }, include: CARE_INCLUDE });
    if (!care) throw new NotFoundException('Suivi de grossesse introuvable.');
    const invoiceIds = [care.invoiceId, ...care.visits.map((visit) => visit.invoiceId)].filter((id): id is string => Boolean(id));
    const [invoices, pricing] = await Promise.all([
      invoiceIds.length ? this.prisma.invoice.findMany({ where: { id: { in: invoiceIds }, clinicId: actor.clinicId }, select: { id: true, status: true, totalAmount: true } }) : Promise.resolve([] as InvoiceState[]),
      this.pricing(actor.clinicId),
    ]);
    return this.view(care, new Date(), new Map(invoices.map((invoice) => [invoice.id, invoice])), pricing);
  }

  private view(care: CareRow, now: Date, invoices = new Map<string, InvoiceState>(), pricing: AntenatalPricing = FREE_ANTENATAL) {
    const billing = (invoiceId: string | null) => {
      const invoice = invoiceId ? invoices.get(invoiceId) : null;
      return invoice ? { invoiceId: invoice.id, status: invoice.status, amount: Number(invoice.totalAmount) } : null;
    };
    const weeks = gestationalWeeks(care.lastMenstrualPeriod, now);
    const previous = care.visits
      .filter((visit) => visit.status === 'DONE' && visit.completedAt && visit.nursingAct)
      .map((visit) => {
        const values = (visit.nursingAct?.values ?? {}) as Record<string, unknown>;
        return { completedAt: visit.completedAt as Date, care: Array.isArray(values.care) ? values.care.map(String) : [] };
      });
    const waiting = care.visits.find((visit) => visit.status === 'WAITING');
    return {
      id: care.id,
      status: care.status,
      patient: { id: care.patient.id, name: fullName(care.patient), age: ageOf(care.patient.dateOfBirth, now), phone: care.patient.phone },
      lastMenstrualPeriod: care.lastMenstrualPeriod,
      expectedDeliveryDate: care.expectedDeliveryDate,
      weeks,
      gravida: care.gravida,
      parity: care.parity,
      calendar: CPN_SLOTS,
      pricing,
      packageBilling: billing(care.invoiceId),
      visits: care.visits.map((visit) => {
        const slot = slotOf(care.lastMenstrualPeriod, visit.windowStart, visit.windowEnd);
        const late = visit.status === 'PLANNED' && visit.windowEnd.getTime() < now.getTime();
        return {
          id: visit.id,
          number: visit.number,
          slot: slot ? { key: slot.key, label: slot.label, target: slot.target } : null,
          windowStart: visit.windowStart,
          windowEnd: visit.windowEnd,
          status: late ? 'MISSED' : visit.status,
          arrivedAt: visit.arrivedAt,
          completedAt: visit.completedAt,
          gestationalWeeks: visit.gestationalWeeks,
          dangerSigns: visit.dangerSigns,
          referred: visit.referred,
          billing: billing(visit.invoiceId),
          nurse: visit.nurse ? fullName(visit.nurse) : null,
          values: visit.nursingAct?.values ?? null,
          alertReasons: visit.nursingAct?.alertReasons ?? [],
        };
      }),
      waitingVisitId: waiting?.id ?? null,
      recommendations: waiting ? recommendations(weeks, waiting.number, previous, now) : [],
    };
  }

  /** Maternity: the women waiting for their CPN, and the visits missed. */
  async queue(actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, [RoleSlug.NURSE, RoleSlug.MIDWIFE, RoleSlug.ADMIN, RoleSlug.SUPER_ADMIN], 'File CPN réservée à la maternité.');
    await this.requireMaternityNurseOrManager(actor);
    const now = new Date();
    const [waiting, missed] = await Promise.all([
      this.prisma.antenatalVisit.findMany({
        where: { clinicId: actor.clinicId, status: 'WAITING', care: { status: 'ACTIVE' } },
        orderBy: { arrivedAt: 'asc' },
        take: 100,
        select: { id: true, number: true, arrivedAt: true, care: { select: { id: true, lastMenstrualPeriod: true, expectedDeliveryDate: true, patient: { select: { id: true, firstName: true, middleName: true, lastName: true, dateOfBirth: true } } } } },
      }),
      this.prisma.antenatalVisit.findMany({
        where: { clinicId: actor.clinicId, status: 'PLANNED', windowEnd: { lt: now }, care: { status: 'ACTIVE' } },
        orderBy: { windowEnd: 'asc' },
        take: 100,
        select: { id: true, number: true, windowEnd: true, care: { select: { id: true, patient: { select: { id: true, firstName: true, middleName: true, lastName: true, phone: true } } } } },
      }),
    ]);
    return {
      waiting: waiting.map((visit) => ({
        visitId: visit.id,
        careId: visit.care.id,
        number: visit.number,
        arrivedAt: visit.arrivedAt,
        patient: { id: visit.care.patient.id, name: fullName(visit.care.patient), age: ageOf(visit.care.patient.dateOfBirth, now) },
        weeks: gestationalWeeks(visit.care.lastMenstrualPeriod, now),
        expectedDeliveryDate: visit.care.expectedDeliveryDate,
      })),
      missed: missed.map((visit) => ({ visitId: visit.id, careId: visit.care.id, number: visit.number, windowEnd: visit.windowEnd, patient: { id: visit.care.patient.id, name: fullName(visit.care.patient), phone: visit.care.patient.phone } })),
    };
  }

  private async requireMaternityNurseOrManager(actor: OperationalClinicActor) {
    if (this.has(actor, [RoleSlug.ADMIN, RoleSlug.SUPER_ADMIN, RoleSlug.MIDWIFE])) return;
    const assignment = await this.prisma.nurseAssignment.findUnique({ where: { userId: actor.id }, select: { primaryService: true, reinforcementService: true, reinforcementUntil: true, supervisedService: true } });
    const services = activeServices(assignment).map((item) => item.code);
    if (!services.includes('MATERNITY') && !services.includes('NURSING_DIRECTOR')) throw new ForbiddenException('La CPN est réalisée par les infirmiers de la maternité.');
  }

  /** Maternity nurse: carries out the waiting visit. */
  async complete(visitId: string, values: unknown, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, [RoleSlug.NURSE], 'La CPN est réalisée par un infirmier de la maternité.');
    const visit = await this.prisma.antenatalVisit.findFirst({
      where: { id: visitId, clinicId: actor.clinicId },
      select: { id: true, status: true, careId: true, care: { select: { status: true, patientId: true, lastMenstrualPeriod: true } } },
    });
    if (!visit) throw new NotFoundException('Visite CPN introuvable.');
    if (visit.care.status !== 'ACTIVE') throw new BadRequestException('Ce suivi de grossesse est clôturé.');
    if (visit.status !== 'WAITING') throw new ConflictException(visit.status === 'DONE' ? 'Cette visite a déjà été réalisée.' : 'La réception n’a pas encore enregistré l’arrivée de la patiente pour cette visite.');

    const act = await this.nursing.record({ service: 'MATERNITY', actCode: 'CPN_VISIT', patientId: visit.care.patientId, values }, actorInput, { pathway: 'antenatal' });
    const definition = findAct('MATERNITY', 'CPN_VISIT');
    const recorded = (act.values ?? {}) as Record<string, unknown>;
    const dangerSigns = (definition?.fields ?? []).filter((field) => field.key.startsWith('danger') && recorded[field.key] === true).map((field) => field.label);
    const now = new Date();
    const updated = await this.prisma.antenatalVisit.updateMany({
      where: { id: visit.id, status: 'WAITING' },
      data: { status: 'DONE', nurseId: actor.id, completedAt: now, gestationalWeeks: gestationalWeeks(visit.care.lastMenstrualPeriod, now), nursingActId: act.id, dangerSigns, referred: dangerSigns.length > 0 },
    });
    if (!updated.count) throw new ConflictException('Cette visite vient d’être réalisée par un autre infirmier.');
    return { act, dangerSigns, referred: dangerSigns.length > 0, care: await this.care(visit.careId, actorInput) };
  }

  /** Delivery or end of the follow-up. */
  async close(careId: string, reason: string | undefined, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, [RoleSlug.NURSE, RoleSlug.MIDWIFE, RoleSlug.ADMIN, RoleSlug.SUPER_ADMIN], 'Clôture réservée à la maternité.');
    await this.requireMaternityNurseOrManager(actor);
    const status = reason === 'DELIVERED' ? 'DELIVERED' : 'CLOSED';
    const updated = await this.prisma.antenatalCare.updateMany({ where: { id: careId, clinicId: actor.clinicId, status: 'ACTIVE' }, data: { status, closedAt: new Date(), closedReason: status === 'DELIVERED' ? 'Accouchement' : 'Suivi clôturé' } });
    if (!updated.count) throw new NotFoundException('Suivi de grossesse actif introuvable.');
    return this.care(careId, actorInput);
  }
}
