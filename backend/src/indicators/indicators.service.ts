import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { RoleSlug } from '@prisma/client';
import { AuthenticatedActor, ClinicContextService } from '../core/clinic-context.service';
import { PrismaService } from '../prisma/prisma.service';
import { averageLengthOfStay, mortalityRate, occupancyRate, patientDaysInWindow, round1, turnover } from './indicator-rules';

const DIRECTION: RoleSlug[] = [RoleSlug.ADMIN, RoleSlug.SUPER_ADMIN, RoleSlug.MEDICAL_DIRECTOR, RoleSlug.FINANCE];
const BOARD: RoleSlug[] = [...DIRECTION, RoleSlug.NURSE, RoleSlug.MIDWIFE, RoleSlug.PHYSICIAN, RoleSlug.SURGEON, RoleSlug.RECEPTIONIST];
const ACTIVE = ['ADMITTED', 'TRANSFERRED', 'CANCELLATION_REQUESTED'] as const;
const DAY = 86_400_000;

/**
 * Whole-hospital bed board and the management indicators of the direction:
 * occupancy, average length of stay, hospital mortality, bed turnover per
 * service, and the revenue invoiced and collected by activity and by service.
 */
@Injectable()
export class IndicatorsService {
  constructor(private readonly prisma: PrismaService, private readonly clinicContext: ClinicContextService) {}

  private async actor(input: AuthenticatedActor | undefined, roles: RoleSlug[]) {
    const actor = await this.clinicContext.requireOperationalActor(input);
    if (!roles.some((role) => actor.primaryRole === role || actor.roles.includes(role))) throw new ForbiddenException('Réservé à la direction et aux services concernés.');
    return actor;
  }

  /** Every hospitalization bed of the establishment, grouped by service, with its occupant. */
  async bedBoard(actorInput?: AuthenticatedActor, now = new Date()) {
    const actor = await this.actor(actorInput, BOARD);
    const rooms = await this.prisma.room.findMany({
      where: { kind: 'HOSPITALIZATION', serviceUnit: { clinicId: actor.clinicId } },
      orderBy: [{ serviceUnit: { name: 'asc' } }, { number: 'asc' }],
      include: {
        serviceUnit: { select: { id: true, name: true, category: true } },
        beds: { orderBy: { code: 'asc' }, include: { hospitalization: { select: { id: true, admittedAt: true, admissionReason: true, patient: { select: { id: true, firstName: true, lastName: true, gender: true, dateOfBirth: true } } } } } },
      },
    });
    const units = new Map<string, { id: string; name: string; category: string; rooms: unknown[]; totals: Record<string, number> }>();
    for (const room of rooms) {
      const unit = units.get(room.serviceUnitId) ?? { id: room.serviceUnit.id, name: room.serviceUnit.name, category: String(room.serviceUnit.category), rooms: [], totals: { beds: 0, FREE: 0, OCCUPIED: 0, CLEANING: 0, RESERVED: 0 } };
      unit.rooms.push({
        id: room.id, number: room.number, name: room.name, floor: room.floor, building: room.building, status: room.status,
        beds: room.beds.map((bed) => ({ id: bed.id, code: bed.code, status: bed.status, occupant: bed.hospitalization ? { hospitalizationId: bed.hospitalization.id, patient: bed.hospitalization.patient, reason: bed.hospitalization.admissionReason, admittedAt: bed.hospitalization.admittedAt, days: Math.floor((now.getTime() - bed.hospitalization.admittedAt.getTime()) / DAY) } : null })),
      });
      for (const bed of room.beds) { unit.totals.beds += 1; unit.totals[bed.status] = (unit.totals[bed.status] ?? 0) + 1; }
      units.set(room.serviceUnitId, unit);
    }
    const list = [...units.values()].map((unit) => ({ ...unit, occupancy: unit.totals.beds ? round1((unit.totals.OCCUPIED / unit.totals.beds) * 100) : null }));
    const totals = list.reduce((sum, unit) => { for (const [key, value] of Object.entries(unit.totals)) sum[key] = (sum[key] ?? 0) + value; return sum; }, {} as Record<string, number>);
    const waiting = await this.prisma.hospitalization.count({ where: { clinicId: actor.clinicId, deletedAt: null, status: { in: [...ACTIVE] }, bed: null } });
    return { units: list, totals, occupancy: totals.beds ? round1(((totals.OCCUPIED ?? 0) / totals.beds) * 100) : null, admittedWithoutBed: waiting, at: now };
  }

  /** Management indicators for [from, to) — default: the current month up to now. */
  async indicators(query: { from?: string; to?: string }, actorInput?: AuthenticatedActor, now = new Date()) {
    const actor = await this.actor(actorInput, DIRECTION);
    const from = query.from ? new Date(query.from) : new Date(now.getFullYear(), now.getMonth(), 1);
    const to = query.to ? new Date(query.to) : now;
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to <= from) throw new BadRequestException('Période invalide.');
    if (to.getTime() - from.getTime() > 400 * DAY) throw new BadRequestException('Période limitée à 13 mois.');
    const clinicId = actor.clinicId;

    const [stays, beds, deaths, units, invoices, payments, consultations] = await Promise.all([
      this.prisma.hospitalization.findMany({
        where: { clinicId, deletedAt: null, admittedAt: { lt: to }, OR: [{ dischargedAt: null }, { dischargedAt: { gte: from } }], status: { not: 'CANCELLATION_REQUESTED' } },
        select: { id: true, patientId: true, serviceUnitId: true, admittedAt: true, dischargedAt: true, status: true },
      }),
      this.prisma.bed.findMany({ where: { room: { kind: 'HOSPITALIZATION', serviceUnit: { clinicId } } }, select: { room: { select: { serviceUnitId: true } } } }),
      this.prisma.patientDeathRecord.findMany({ where: { clinicId, OR: [{ occurredAt: { gte: from, lt: to } }, { occurredAt: null, reportedAt: { gte: from, lt: to } }] }, select: { patientId: true, occurredAt: true, reportedAt: true } }),
      this.prisma.serviceUnit.findMany({ where: { clinicId }, select: { id: true, name: true } }),
      this.prisma.invoice.findMany({ where: { clinicId, deletedAt: null, issuedAt: { gte: from, lt: to }, status: { not: 'CANCELLED' } }, select: { id: true, type: true, totalAmount: true, balanceDue: true } }),
      this.prisma.payment.findMany({ where: { deletedAt: null, paidAt: { gte: from, lt: to }, invoice: { clinicId } }, select: { amount: true, method: true } }),
      this.prisma.consultation.count({ where: { clinicId, deletedAt: null, createdAt: { gte: from, lt: to } } }),
    ]);

    // A death is "in hospital" when it falls during one of the patient's stays.
    const deathAt = (row: { occurredAt: Date | null; reportedAt: Date }) => row.occurredAt ?? row.reportedAt;
    const inHospital = deaths.map((death) => ({ death, stay: stays.find((stay) => stay.patientId === death.patientId && stay.admittedAt <= deathAt(death) && (!stay.dischargedAt || stay.dischargedAt.getTime() >= deathAt(death).getTime() - DAY)) })).filter((row) => row.stay);
    const deathStayIds = new Set(inHospital.map((row) => row.stay!.id));
    const ended = stays.filter((stay) => stay.dischargedAt && stay.dischargedAt >= from && stay.dischargedAt < to);
    const discharges = ended.filter((stay) => !deathStayIds.has(stay.id));

    const bedsBy = new Map<string, number>();
    for (const bed of beds) bedsBy.set(bed.room.serviceUnitId, (bedsBy.get(bed.room.serviceUnitId) ?? 0) + 1);
    const unitIds = new Set<string>([...bedsBy.keys(), ...stays.map((stay) => stay.serviceUnitId).filter(Boolean) as string[]]);
    const perUnit = [...unitIds].map((unitId) => {
      const unitStays = stays.filter((stay) => stay.serviceUnitId === unitId);
      const days = unitStays.reduce((sum, stay) => sum + patientDaysInWindow(stay.admittedAt, stay.dischargedAt, from, to), 0);
      const unitEnded = ended.filter((stay) => stay.serviceUnitId === unitId);
      const unitDeaths = inHospital.filter((row) => row.stay!.serviceUnitId === unitId).length;
      const unitDischarges = unitEnded.filter((stay) => !deathStayIds.has(stay.id)).length;
      return {
        serviceUnitId: unitId, name: units.find((unit) => unit.id === unitId)?.name ?? 'Service non précisé', beds: bedsBy.get(unitId) ?? 0,
        admissions: unitStays.filter((stay) => stay.admittedAt >= from).length, patientDays: round1(days),
        occupancy: occupancyRate(days, bedsBy.get(unitId) ?? 0, from, to),
        averageLengthOfStay: averageLengthOfStay(unitEnded.map((stay) => ({ admittedAt: stay.admittedAt, dischargedAt: stay.dischargedAt! }))),
        deaths: unitDeaths, discharges: unitDischarges, mortality: mortalityRate(unitDeaths, unitDischarges), turnover: turnover(unitDischarges + unitDeaths, bedsBy.get(unitId) ?? 0),
      };
    }).sort((a, b) => a.name.localeCompare(b.name));

    const totalBeds = beds.length;
    const patientDays = stays.reduce((sum, stay) => sum + patientDaysInWindow(stay.admittedAt, stay.dischargedAt, from, to), 0);

    // Revenue: invoiced by activity (invoice type) and by billed service (invoice lines), collected by payment method.
    const lines = invoices.length ? await this.prisma.invoiceLine.findMany({ where: { invoiceId: { in: invoices.map((row) => row.id) }, deletedAt: null }, select: { serviceId: true, totalAmount: true } }) : [];
    const services = await this.prisma.service.findMany({ where: { id: { in: [...new Set(lines.map((line) => line.serviceId).filter(Boolean) as string[])] } }, select: { id: true, name: true } });
    const sumBy = <T,>(rows: T[], key: (row: T) => string, value: (row: T) => number) => {
      const map = new Map<string, number>();
      for (const row of rows) map.set(key(row), (map.get(key(row)) ?? 0) + value(row));
      return [...map.entries()].map(([label, amount]) => ({ label, amount: Math.round(amount) })).sort((a, b) => b.amount - a.amount);
    };
    const invoiced = invoices.reduce((sum, row) => sum + Number(row.totalAmount), 0);
    const collected = payments.reduce((sum, row) => sum + Number(row.amount), 0);

    return {
      period: { from, to, days: round1((to.getTime() - from.getTime()) / DAY) },
      hospital: {
        beds: totalBeds, admissions: stays.filter((stay) => stay.admittedAt >= from).length, patientDays: round1(patientDays),
        occupancy: occupancyRate(patientDays, totalBeds, from, to),
        averageLengthOfStay: averageLengthOfStay(ended.map((stay) => ({ admittedAt: stay.admittedAt, dischargedAt: stay.dischargedAt! }))),
        discharges: discharges.length, inHospitalDeaths: inHospital.length, allDeaths: deaths.length,
        mortality: mortalityRate(inHospital.length, discharges.length), turnover: turnover(ended.length, totalBeds), consultations,
      },
      perUnit,
      revenue: {
        invoiced: Math.round(invoiced), collected: Math.round(collected), outstanding: Math.round(invoices.reduce((sum, row) => sum + Number(row.balanceDue), 0)),
        collectionRate: invoiced ? round1((collected / invoiced) * 100) : null,
        byActivity: sumBy(invoices, (row) => String(row.type), (row) => Number(row.totalAmount)),
        byService: sumBy(lines, (line) => services.find((service) => service.id === line.serviceId)?.name ?? 'Autres prestations', (line) => Number(line.totalAmount)),
        byMethod: sumBy(payments, (row) => String(row.method), (row) => Number(row.amount)),
      },
      definitions: {
        occupancy: 'Journées d’hospitalisation ÷ (lits × jours de la période) × 100',
        averageLengthOfStay: 'Durée moyenne des séjours terminés dans la période (jours)',
        mortality: 'Décès survenus pendant un séjour ÷ (sorties + décès) × 100',
        turnover: 'Sorties (vivantes ou décès) par lit sur la période',
      },
    };
  }
}
