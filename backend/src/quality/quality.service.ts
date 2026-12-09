import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, RoleSlug } from '@prisma/client';
import { AuthenticatedActor, ClinicContextService } from '../core/clinic-context.service';
import { PrismaService } from '../prisma/prisma.service';
import { isQualityKind, QUALITY_KINDS } from './quality-rules';

const OVERSIGHT: string[] = [RoleSlug.MEDICAL_DIRECTOR, RoleSlug.ADMIN, RoleSlug.SUPER_ADMIN];
const PATIENT_KINDS = ['BRADEN', 'MORSE', 'DOULEUR', 'DIALYSE_SEROLOGIE', 'DOSE_IMAGERIE', 'REGIME', 'INFECTION_NOSOCOMIALE'];

/**
 * Scored clinical and safety records. The client sends the raw items; the
 * server validates them, computes the score, the level and the alert, and
 * stamps the author and the time. Alerts are acknowledged, never erased.
 */
@Injectable()
export class QualityService {
  constructor(private readonly prisma: PrismaService, private readonly clinicContext: ClinicContextService) {}

  private async actor(input?: AuthenticatedActor) {
    return this.clinicContext.requireOperationalActor(input);
  }

  kinds() {
    return Object.entries(QUALITY_KINDS).map(([kind, rule]) => ({ kind, label: rule.label, roles: rule.roles, patient: PATIENT_KINDS.includes(kind) }));
  }

  async record(input: { kind?: string; patientId?: string; refId?: string; data?: Record<string, unknown>; note?: string }, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput);
    if (!isQualityKind(input.kind)) throw new BadRequestException('Type d’enregistrement inconnu.');
    const kind = input.kind;
    const rule = QUALITY_KINDS[kind];
    if (!rule.roles.includes(actor.primaryRole) && !actor.roles.some((role) => rule.roles.includes(role))) throw new ForbiddenException(`${rule.label} : réservé à ${rule.roles.join(', ').toLowerCase()}.`);
    const patientId = typeof input.patientId === 'string' && input.patientId ? input.patientId : null;
    if (PATIENT_KINDS.includes(kind) && kind !== 'INFECTION_NOSOCOMIALE' && !patientId) throw new BadRequestException('Patient requis pour cet enregistrement.');
    if (patientId && !(await this.prisma.patient.findFirst({ where: { id: patientId, clinicId: actor.clinicId }, select: { id: true } }))) throw new BadRequestException('Patient introuvable.');
    const data = input.data ?? {};
    let previousValues: number[] | undefined;
    if (kind === 'LAB_QC') {
      const previous = await this.prisma.qualityRecord.findMany({ where: { clinicId: actor.clinicId, kind, AND: [{ data: { path: ['analyte'], equals: String(data.analyte ?? '').trim() } }, { data: { path: ['niveau'], equals: String(data.niveau ?? '') } }] }, orderBy: { recordedAt: 'desc' }, take: 9, select: { data: true } });
      previousValues = previous.map((row) => Number((row.data as { valeur?: number }).valeur)).filter(Number.isFinite);
    }
    let evaluated;
    try { evaluated = rule.evaluate(data, { previousValues }); } catch (error) { throw new BadRequestException((error as Error).message); }
    const row = await this.prisma.qualityRecord.create({
      data: { clinicId: actor.clinicId, kind, patientId, refId: typeof input.refId === 'string' ? input.refId.slice(0, 64) : null, data: evaluated.data as Prisma.InputJsonValue, score: evaluated.score, level: evaluated.level, alert: evaluated.alert, message: evaluated.message, note: typeof input.note === 'string' ? input.note.trim().slice(0, 2000) || null : null, recordedById: actor.id },
    });
    if (row.alert) await this.prisma.auditTrail.create({ data: { actorId: actor.id, entity: 'QualityRecord', entityId: row.id, action: 'CREATE', after: { kind, level: row.level, alert: true } } });
    return row;
  }

  async list(query: { kind?: string; patientId?: string; alerts?: string; days?: string }, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput);
    const days = Math.min(Math.max(Number(query.days) || 30, 1), 366);
    return this.prisma.qualityRecord.findMany({
      where: { clinicId: actor.clinicId, recordedAt: { gte: new Date(Date.now() - days * 86_400_000) }, ...(isQualityKind(query.kind) ? { kind: query.kind } : {}), ...(query.patientId ? { patientId: query.patientId } : {}), ...(query.alerts === 'open' ? { alert: true, acknowledgedAt: null } : query.alerts === 'true' ? { alert: true } : {}) },
      orderBy: { recordedAt: 'desc' }, take: 500, include: { patient: { select: { id: true, firstName: true, lastName: true } } },
    });
  }

  async acknowledge(id: string, note: string | undefined, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput);
    const row = await this.prisma.qualityRecord.findFirst({ where: { id, clinicId: actor.clinicId } });
    if (!row) throw new NotFoundException('Enregistrement introuvable.');
    if (!row.alert) throw new BadRequestException('Cet enregistrement n’est pas une alerte.');
    if (row.acknowledgedAt) throw new ConflictException('Alerte déjà prise en charge.');
    const rule = QUALITY_KINDS[row.kind];
    if (row.recordedById === actor.id && !OVERSIGHT.includes(actor.primaryRole)) throw new ForbiddenException('La prise en charge d’une alerte est faite par une autre personne que l’auteur.');
    if (!rule.roles.includes(actor.primaryRole) && !OVERSIGHT.includes(actor.primaryRole)) throw new ForbiddenException('Réservé aux professionnels concernés.');
    const text = note?.trim();
    if (!text) throw new BadRequestException('Décrivez la mesure prise.');
    return this.prisma.qualityRecord.update({ where: { id }, data: { acknowledgedById: actor.id, acknowledgedAt: new Date(), note: [row.note, `Mesure : ${text.slice(0, 1000)}`].filter(Boolean).join('\n') } });
  }

  /** Alerts and volumes per kind for the quality / hygiene committee. */
  async summary(days: number, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput);
    const since = new Date(Date.now() - Math.min(Math.max(days || 30, 1), 366) * 86_400_000);
    const rows = await this.prisma.qualityRecord.groupBy({ by: ['kind', 'alert'], where: { clinicId: actor.clinicId, recordedAt: { gte: since } }, _count: { _all: true } });
    const open = await this.prisma.qualityRecord.groupBy({ by: ['kind'], where: { clinicId: actor.clinicId, alert: true, acknowledgedAt: null }, _count: { _all: true } });
    const waste = await this.prisma.qualityRecord.findMany({ where: { clinicId: actor.clinicId, kind: 'DECHETS', recordedAt: { gte: since } }, select: { data: true } });
    const wasteByCategory: Record<string, number> = {};
    for (const row of waste) { const data = row.data as { categorie?: string; poidsKg?: number }; wasteByCategory[data.categorie ?? '?'] = Math.round(((wasteByCategory[data.categorie ?? '?'] ?? 0) + Number(data.poidsKg ?? 0)) * 100) / 100; }
    return {
      since,
      kinds: Object.keys(QUALITY_KINDS).map((kind) => ({ kind, label: QUALITY_KINDS[kind].label, total: rows.filter((row) => row.kind === kind).reduce((s, row) => s + row._count._all, 0), alerts: rows.find((row) => row.kind === kind && row.alert)?._count._all ?? 0, open: open.find((row) => row.kind === kind)?._count._all ?? 0 })),
      wasteByCategory,
    };
  }

  /** Current diet of every hospitalised patient (latest REGIME record), for the kitchen. */
  async diets(actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput);
    const stays = await this.prisma.hospitalization.findMany({ where: { clinicId: actor.clinicId, deletedAt: null, status: { in: ['ADMITTED', 'TRANSFERRED'] } }, select: { patientId: true, bedNumber: true, ServiceUnit: { select: { name: true } }, bed: { select: { code: true, room: { select: { number: true } } } }, patient: { select: { firstName: true, lastName: true } } } });
    const diets = await this.prisma.qualityRecord.findMany({ where: { clinicId: actor.clinicId, kind: 'REGIME', patientId: { in: stays.map((stay) => stay.patientId) } }, orderBy: { recordedAt: 'desc' }, select: { patientId: true, data: true, recordedAt: true } });
    const allergies = await this.prisma.allergy.findMany({ where: { patientId: { in: stays.map((stay) => stay.patientId) }, resolved: false }, select: { patientId: true, substance: true } });
    return stays.map((stay) => ({ patientId: stay.patientId, patient: stay.patient, service: stay.ServiceUnit?.name ?? null, room: stay.bed?.room.number ?? null, bed: stay.bed?.code ?? stay.bedNumber, diet: diets.find((row) => row.patientId === stay.patientId) ?? null, allergies: allergies.filter((row) => row.patientId === stay.patientId).map((row) => row.substance) }))
      .sort((a, b) => String(a.service).localeCompare(String(b.service)) || String(a.room).localeCompare(String(b.room)));
  }

  /** Where a sterilised set went: its cycles and the surgical counts that used it. */
  async traceSet(set: string, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput);
    const name = set.trim();
    if (!name) throw new BadRequestException('Nom du set requis.');
    const [cycles, uses] = await Promise.all([
      this.prisma.qualityRecord.findMany({ where: { clinicId: actor.clinicId, kind: 'STERILIZATION', data: { path: ['sets'], array_contains: [name] } }, orderBy: { recordedAt: 'desc' }, take: 50 }),
      this.prisma.qualityRecord.findMany({ where: { clinicId: actor.clinicId, kind: 'SURGICAL_COUNT', data: { path: ['sets'], array_contains: [name] } }, orderBy: { recordedAt: 'desc' }, take: 50, include: { patient: { select: { id: true, firstName: true, lastName: true } } } }),
    ]);
    return { set: name, cycles, uses };
  }
}
