import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AuthenticatedActor, ClinicContextService } from '../core/clinic-context.service';
import { PrismaService } from '../prisma/prisma.service';
import { buildMeasures, MEASURES, nursingPoints } from './patient-summary';

const HOURS_72 = 72 * 3_600_000;
const LAB_DONE = ['AVAILABLE', 'SENT', 'COMPLETED', 'VERIFIED', 'CANCELLED'];

/**
 * Operational memory of a patient: what a professional needs to understand
 * the situation in seconds when opening the record. Read-only, built from
 * what was documented; every line carries its date and its source.
 */
@Injectable()
export class PatientSummaryService {
  constructor(private readonly prisma: PrismaService, private readonly clinicContext: ClinicContextService) {}

  async summary(patientId: string, actorInput?: AuthenticatedActor, now = new Date()) {
    const actor = await this.clinicContext.requireOperationalActor(actorInput);
    if (actor.primaryRole === 'PATIENT') throw new ForbiddenException('Réservé aux professionnels.');
    const patient = await this.prisma.patient.findFirst({ where: { id: patientId, clinicId: actor.clinicId, deletedAt: null }, select: { id: true, firstName: true, lastName: true, gender: true, dateOfBirth: true } });
    if (!patient) throw new NotFoundException('Patient introuvable dans votre établissement.');
    const since = new Date(now.getTime() - HOURS_72);
    const [allergies, histories, vitals, acts, prescriptions, events, labs, images] = await Promise.all([
      this.prisma.allergy.findMany({ where: { patientId, deletedAt: null, resolved: false }, select: { substance: true, reaction: true, severity: true, recordedAt: true }, orderBy: { recordedAt: 'desc' } }),
      this.prisma.medicalHistory.findMany({ where: { patientId }, select: { kind: true, details: true, eventDate: true }, orderBy: { eventDate: 'desc' }, take: 8 }),
      this.prisma.vitalSign.findMany({ where: { patientId }, select: { type: true, value: true, recordedAt: true }, orderBy: { recordedAt: 'desc' }, take: 60 }),
      this.prisma.nursingAct.findMany({ where: { patientId, clinicId: actor.clinicId }, select: { actCode: true, values: true, performedAt: true, alert: true, alertReasons: true }, orderBy: { performedAt: 'desc' }, take: 60 }),
      this.prisma.prescription.findMany({
        where: { patientId, clinicId: actor.clinicId, deletedAt: null, status: { notIn: ['CANCELLED'] }, prescribingDate: { gte: new Date(now.getTime() - 30 * 86_400_000) } },
        select: { prescribingDate: true, status: true, lineItems: { where: { deletedAt: null }, select: { dosage: true, frequency: true, durationDays: true, medication: { select: { name: true } } } } },
        orderBy: { prescribingDate: 'desc' }, take: 5,
      }),
      this.prisma.careEvent.findMany({ where: { patientId, clinicId: actor.clinicId, occurredAt: { gte: since }, correctsEventId: null, corrections: { none: {} } }, select: { type: true, summary: true, occurredAt: true, careUnit: { select: { name: true } } }, orderBy: { occurredAt: 'desc' }, take: 12 }),
      this.prisma.labRequest.findMany({ where: { patientId, deletedAt: null, status: { notIn: LAB_DONE as never } }, select: { status: true, createdAt: true, items: { where: { deletedAt: null }, select: { labTest: { select: { name: true } } } } }, take: 10 }),
      this.prisma.imagingRequest.findMany({ where: { patientId, deletedAt: null, status: { notIn: ['VERIFIED', 'CANCELLED'] } }, select: { status: true, createdAt: true, modality: true, bodyPart: true }, take: 10 }),
    ]);
    const vitalKey = Object.fromEntries(Object.entries(MEASURES).filter(([, definition]) => definition.vitalType).map(([key, definition]) => [definition.vitalType!, key]));
    const points = [
      ...vitals.filter((row) => vitalKey[row.type]).map((row) => ({ key: vitalKey[row.type], value: row.value, at: row.recordedAt, source: 'Constantes' })),
      ...nursingPoints(acts),
    ];
    const alerts = acts.filter((act) => act.alert && act.performedAt >= since).map((act) => ({ at: act.performedAt, label: act.alertReasons.join(', ') || act.actCode, source: `Geste infirmier ${act.actCode}` }));
    return {
      generatedAt: now,
      patient,
      allergies: allergies.map((row) => ({ substance: row.substance, reaction: row.reaction, severity: row.severity, at: row.recordedAt })),
      history: histories.map((row) => ({ kind: row.kind, details: row.details, at: row.eventDate })),
      measures: buildMeasures(points, now),
      treatments: prescriptions.flatMap((prescription) => prescription.lineItems.map((line) => ({ name: line.medication.name, dosage: line.dosage, frequency: line.frequency, durationDays: line.durationDays, prescribedAt: prescription.prescribingDate, status: prescription.status }))),
      recentEvents: events.map((event) => ({ type: event.type, summary: event.summary, at: event.occurredAt, unit: event.careUnit?.name ?? null })),
      alerts,
      pendingExams: [
        ...labs.map((row) => ({ kind: 'Laboratoire', label: row.items.map((item) => item.labTest.name).join(', ') || 'Analyse', status: row.status, since: row.createdAt })),
        ...images.map((row) => ({ kind: 'Imagerie', label: `${row.modality} ${row.bodyPart}`, status: row.status, since: row.createdAt })),
      ],
    };
  }
}
