import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { Prisma, RoleSlug } from '@prisma/client';
import { AuthenticatedActor, ClinicContextService } from '../core/clinic-context.service';
import { PrismaService } from '../prisma/prisma.service';
import { patientDaysInWindow, round1 } from '../indicators/indicator-rules';
import { AGE_BANDS, ageBand, Mapping, PRIORITY_DISEASES, priorityDisease, sexCode, SnisValue, toDhis2Csv, toReadableCsv } from './snis-rules';

const READERS: RoleSlug[] = [RoleSlug.ADMIN, RoleSlug.SUPER_ADMIN, RoleSlug.MEDICAL_DIRECTOR, RoleSlug.FINANCE];
const EDITORS: RoleSlug[] = [RoleSlug.ADMIN, RoleSlug.SUPER_ADMIN, RoleSlug.MEDICAL_DIRECTOR];

/**
 * Monthly SNIS report (RDC health information system) computed from the
 * establishment's own records, exportable as a readable CSV or as a DHIS2
 * data value set once the codes are mapped to the DHIS2 data elements.
 */
@Injectable()
export class SnisService {
  constructor(private readonly prisma: PrismaService, private readonly clinicContext: ClinicContextService) {}

  private async actor(input: AuthenticatedActor | undefined, roles: RoleSlug[]) {
    const actor = await this.clinicContext.requireOperationalActor(input);
    if (!roles.some((role) => actor.primaryRole === role || actor.roles.includes(role))) throw new ForbiddenException('Rapport SNIS réservé à la direction.');
    return actor;
  }

  private month(value?: string, now = new Date()) {
    const match = /^(\d{4})-(\d{2})$/.exec(value ?? '');
    const year = match ? Number(match[1]) : now.getFullYear();
    const month = match ? Number(match[2]) - 1 : now.getMonth() - 1;
    const from = new Date(Date.UTC(year, month, 1));
    const to = new Date(Date.UTC(year, month + 1, 1));
    if (Number.isNaN(from.getTime()) || from > now) throw new BadRequestException('Mois invalide (format AAAA-MM, mois écoulé ou en cours).');
    return { from, to, period: `${from.getUTCFullYear()}${String(from.getUTCMonth() + 1).padStart(2, '0')}` };
  }

  async settings(actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, READERS);
    const row = await this.prisma.snisSetting.findUnique({ where: { clinicId: actor.clinicId } });
    return { orgUnit: row?.orgUnit ?? null, mapping: (row?.mapping ?? {}) as Mapping };
  }

  async saveSettings(input: { orgUnit?: string; mapping?: Mapping }, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, EDITORS);
    const orgUnit = typeof input.orgUnit === 'string' && input.orgUnit.trim() ? input.orgUnit.trim().slice(0, 64) : null;
    const mapping: Mapping = {};
    for (const [code, target] of Object.entries(input.mapping ?? {})) {
      if (!/^[A-Z0-9_+-]{1,64}$/.test(code) || typeof target?.dataElement !== 'string' || !target.dataElement.trim()) continue;
      mapping[code] = { dataElement: target.dataElement.trim().slice(0, 64), ...(target.categoryOptionCombo?.trim() ? { categoryOptionCombo: target.categoryOptionCombo.trim().slice(0, 64) } : {}) };
    }
    const data = { orgUnit, mapping: mapping as Prisma.InputJsonValue, updatedById: actor.id };
    await this.prisma.snisSetting.upsert({ where: { clinicId: actor.clinicId }, create: { clinicId: actor.clinicId, ...data }, update: data });
    return { orgUnit, mapping };
  }

  async report(monthValue: string | undefined, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, READERS);
    const { from, to, period } = this.month(monthValue);
    const clinicId = actor.clinicId;
    const inMonth = { gte: from, lt: to };
    const [consultations, stays, beds, deaths, cpn, deliveries, births, vaccinations, diagnoses, labDone] = await Promise.all([
      this.prisma.consultation.findMany({ where: { clinicId, deletedAt: null, status: { not: 'CANCELLED' }, createdAt: inMonth }, select: { patientId: true, encounterType: true, createdAt: true, patient: { select: { gender: true, dateOfBirth: true } } } }),
      this.prisma.hospitalization.findMany({ where: { clinicId, deletedAt: null, admittedAt: { lt: to }, OR: [{ dischargedAt: null }, { dischargedAt: { gte: from } }], status: { not: 'CANCELLATION_REQUESTED' } }, select: { id: true, patientId: true, admittedAt: true, dischargedAt: true } }),
      this.prisma.bed.count({ where: { room: { kind: 'HOSPITALIZATION', serviceUnit: { clinicId } } } }),
      this.prisma.patientDeathRecord.findMany({ where: { clinicId, OR: [{ occurredAt: inMonth }, { occurredAt: null, reportedAt: inMonth }] }, select: { patientId: true, patient: { select: { gender: true, dateOfBirth: true } }, occurredAt: true, reportedAt: true } }),
      this.prisma.antenatalVisit.findMany({ where: { clinicId, status: 'DONE', completedAt: inMonth }, select: { number: true, dangerSigns: true, referred: true } }),
      this.prisma.careEvent.findMany({ where: { clinicId, type: 'DELIVERY', occurredAt: inMonth, correctsEventId: null }, select: { payload: true } }),
      this.prisma.careEvent.findMany({ where: { clinicId, type: 'NEWBORN_REGISTERED', occurredAt: inMonth, correctsEventId: null }, select: { payload: true } }),
      this.prisma.vaccination.findMany({ where: { deletedAt: null, administeredAt: inMonth, patient: { clinicId } }, select: { vaccineName: true, patient: { select: { dateOfBirth: true } }, administeredAt: true } }),
      this.prisma.diagnosis.findMany({ where: { deletedAt: null, recordedAt: inMonth, patient: { clinicId } }, select: { code: true, description: true, patientId: true } }),
      this.prisma.labRequest.count({ where: { clinicId, completedAt: inMonth } }),
    ]);
    const values: SnisValue[] = [];
    const push = (section: string, code: string, label: string, value: number) => values.push({ section, code, label, value: Math.round(value * 10) / 10 });

    // Consultations: total, by age band × sex, new cases (first consultation ever in the establishment), emergencies.
    push('Consultations', 'CONS_TOTAL', 'Consultations, total', consultations.length);
    for (const band of AGE_BANDS) for (const sex of ['M', 'F']) push('Consultations', `CONS_${band}_${sex}`, `Consultations ${band} ${sex === 'M' ? 'masculin' : 'féminin'}`, consultations.filter((row) => ageBand(row.patient.dateOfBirth, row.createdAt) === band && sexCode(row.patient.gender) === sex).length);
    const patientIds = [...new Set(consultations.map((row) => row.patientId))];
    const earlier = patientIds.length ? await this.prisma.consultation.findMany({ where: { clinicId, deletedAt: null, patientId: { in: patientIds }, createdAt: { lt: from } }, select: { patientId: true }, distinct: ['patientId'] }) : [];
    const seen = new Set(earlier.map((row) => row.patientId));
    push('Consultations', 'CONS_NOUV', 'Nouveaux cas (première consultation)', patientIds.filter((id) => !seen.has(id)).length);
    push('Consultations', 'CONS_ANC', 'Anciens cas (reconsultations)', consultations.length - patientIds.filter((id) => !seen.has(id)).length);
    push('Consultations', 'CONS_URG', 'Consultations d’urgence', consultations.filter((row) => row.encounterType === 'EMERGENCY').length);

    // Hospitalisation.
    const ended = stays.filter((stay) => stay.dischargedAt && stay.dischargedAt >= from && stay.dischargedAt < to);
    const deathPatients = new Set(deaths.map((row) => row.patientId));
    const patientDays = stays.reduce((sum, stay) => sum + patientDaysInWindow(stay.admittedAt, stay.dischargedAt, from, to), 0);
    push('Hospitalisation', 'HOSP_LITS', 'Lits montés', beds);
    push('Hospitalisation', 'HOSP_ADM', 'Admissions', stays.filter((stay) => stay.admittedAt >= from).length);
    push('Hospitalisation', 'HOSP_SORT', 'Sorties (vivants)', ended.filter((stay) => !deathPatients.has(stay.patientId)).length);
    push('Hospitalisation', 'HOSP_DECES', 'Décès hospitaliers', stays.filter((stay) => deathPatients.has(stay.patientId)).length);
    push('Hospitalisation', 'HOSP_JH', 'Journées d’hospitalisation', round1(patientDays));
    push('Hospitalisation', 'HOSP_TOL', 'Taux d’occupation des lits (%)', beds ? round1((patientDays / (beds * ((to.getTime() - from.getTime()) / 86_400_000))) * 100) : 0);

    // Santé de la mère et de l’enfant.
    push('Maternité', 'CPN1', 'CPN 1 (premier contact)', cpn.filter((row) => row.number === 1).length);
    push('Maternité', 'CPN4', 'CPN 4 et plus', cpn.filter((row) => row.number >= 4).length);
    push('Maternité', 'CPN_TOTAL', 'Contacts CPN, total', cpn.length);
    push('Maternité', 'CPN_REF', 'Femmes enceintes référées', cpn.filter((row) => row.referred).length);
    const mode = (payload: Prisma.JsonValue) => JSON.stringify(payload ?? {}).toLowerCase();
    push('Maternité', 'ACC_TOTAL', 'Accouchements', deliveries.length);
    push('Maternité', 'ACC_CESAR', 'Césariennes', deliveries.filter((row) => /c[eé]sar/.test(mode(row.payload))).length);
    push('Maternité', 'NAIS_VIV', 'Naissances vivantes', births.length);
    const weight = (payload: Prisma.JsonValue) => { const m = (payload as { measurements?: { weight?: number; weightGrams?: number; poids?: number } } | null)?.measurements; const w = Number(m?.weightGrams ?? m?.weight ?? m?.poids); return Number.isFinite(w) ? (w < 20 ? w * 1000 : w) : null; };
    push('Maternité', 'NAIS_FPN', 'Naissances < 2 500 g', births.filter((row) => { const w = weight(row.payload); return w != null && w < 2500; }).length);

    // Vaccination by antigen; children under 1 year.
    const antigens = new Map<string, number>();
    for (const row of vaccinations) { const key = row.vaccineName.trim().toUpperCase(); antigens.set(key, (antigens.get(key) ?? 0) + 1); }
    for (const [antigen, count] of [...antigens.entries()].sort()) push('Vaccination', `VAC_${antigen.replace(/[^A-Z0-9]+/g, '_').slice(0, 40)}`, `Doses ${antigen}`, count);
    push('Vaccination', 'VAC_0-11M', 'Doses administrées aux enfants de 0-11 mois', vaccinations.filter((row) => ageBand(row.patient.dateOfBirth, row.administeredAt) === '0-11M').length);

    // Maladies prioritaires (cas = patients distincts diagnostiqués dans le mois).
    for (const disease of PRIORITY_DISEASES) push('Maladies prioritaires', disease.code, `${disease.label}, cas`, new Set(diagnoses.filter((row) => priorityDisease(row.code) === disease.code).map((row) => row.patientId)).size);

    // Décès et laboratoire.
    push('Décès', 'DECES_TOTAL', 'Décès, total', deaths.length);
    push('Décès', 'DECES_M', 'Décès, masculin', deaths.filter((row) => sexCode(row.patient.gender) === 'M').length);
    push('Décès', 'DECES_F', 'Décès, féminin', deaths.filter((row) => sexCode(row.patient.gender) === 'F').length);
    push('Décès', 'DECES_0-11M', 'Décès d’enfants de moins d’un an', deaths.filter((row) => ageBand(row.patient.dateOfBirth, row.occurredAt ?? row.reportedAt) === '0-11M').length);
    push('Laboratoire', 'LABO_EXAM', 'Examens de laboratoire réalisés', labDone);

    const topDiagnoses = [...diagnoses.reduce((map, row) => { const key = row.code ? `${row.code} — ${row.description}` : row.description; map.set(key, (map.get(key) ?? 0) + 1); return map; }, new Map<string, number>()).entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([label, count]) => ({ label, count }));
    const uncoded = diagnoses.filter((row) => !row.code).length;
    return { period, from, to, values, topDiagnoses, quality: { diagnosesWithoutIcd: uncoded, diagnoses: diagnoses.length } };
  }

  async exportCsv(monthValue: string | undefined, format: string | undefined, actorInput?: AuthenticatedActor) {
    const report = await this.report(monthValue, actorInput);
    if (format !== 'dhis2') return { filename: `snis-${report.period}.csv`, csv: toReadableCsv(report.values, report.period), unmapped: [] as string[] };
    const settings = await this.settings(actorInput);
    if (!settings.orgUnit) throw new BadRequestException('Renseignez l’unité d’organisation DHIS2 de l’établissement avant l’export.');
    const { csv, unmapped } = toDhis2Csv(report.values, settings.mapping, settings.orgUnit, report.period);
    return { filename: `dhis2-${report.period}.csv`, csv, unmapped };
  }
}
