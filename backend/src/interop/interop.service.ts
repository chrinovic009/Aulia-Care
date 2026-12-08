import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { RoleSlug } from '@prisma/client';
import { AuthenticatedActor, ClinicContextService } from '../core/clinic-context.service';
import { PrismaService } from '../prisma/prisma.service';
import { buildOrm, DICOM_MODALITY, parseOru } from './hl7';

const IMAGING: RoleSlug[] = [RoleSlug.RADIOLOGY_TECHNICIAN, RoleSlug.RADIOLOGIST, RoleSlug.ADMIN, RoleSlug.SUPER_ADMIN];
const LAB: RoleSlug[] = [RoleSlug.LAB_TECHNICIAN, RoleSlug.LAB_MANAGER];

/**
 * Interoperability: modality worklist for the imaging devices (DICOM MWL
 * attributes and HL7 ORM^O01), and import of analyser results (HL7 ORU^R01)
 * as unvalidated results that still go through technical and biological validation.
 */
@Injectable()
export class InteropService {
  constructor(private readonly prisma: PrismaService, private readonly clinicContext: ClinicContextService) {}

  private async actor(input: AuthenticatedActor | undefined, roles: RoleSlug[]) {
    const actor = await this.clinicContext.requireOperationalActor(input);
    if (!roles.some((role) => actor.primaryRole === role || actor.roles.includes(role))) throw new ForbiddenException('Réservé au service concerné.');
    return actor;
  }

  async worklist(query: { modality?: string; format?: string }, actorInput?: AuthenticatedActor, now = new Date()) {
    const actor = await this.actor(actorInput, IMAGING);
    const clinic = await this.prisma.clinic.findUnique({ where: { id: actor.clinicId }, select: { name: true } });
    const rows = await this.prisma.imagingRequest.findMany({
      where: { clinicId: actor.clinicId, deletedAt: null, status: { in: ['REQUESTED', 'SCHEDULED', 'IN_PROGRESS'] }, ...(query.modality && query.modality in DICOM_MODALITY ? { modality: query.modality as never } : {}) },
      orderBy: [{ scheduledAt: 'asc' }, { createdAt: 'asc' }], take: 300,
      select: { id: true, modality: true, bodyPart: true, examSubType: true, urgency: true, scheduledAt: true, createdAt: true, status: true, patient: { select: { id: true, externalId: true, firstName: true, lastName: true, dateOfBirth: true, gender: true } } },
    });
    const items = rows.map((row) => {
      const sex = row.patient.gender?.toUpperCase().startsWith('F') ? 'F' : row.patient.gender?.toUpperCase().startsWith('M') ? 'M' : 'O';
      const scheduled = row.scheduledAt ?? row.createdAt;
      return {
        AccessionNumber: row.id.replace(/-/g, '').slice(0, 16).toUpperCase(), PatientID: row.patient.externalId ?? row.patient.id, PatientName: `${row.patient.lastName}^${row.patient.firstName}`,
        PatientBirthDate: row.patient.dateOfBirth.toISOString().slice(0, 10).replace(/-/g, ''), PatientSex: sex, Modality: DICOM_MODALITY[row.modality] ?? 'OT',
        ScheduledProcedureStepStartDate: scheduled.toISOString().slice(0, 10).replace(/-/g, ''), ScheduledProcedureStepStartTime: scheduled.toISOString().slice(11, 19).replace(/:/g, ''),
        RequestedProcedureDescription: [row.bodyPart, row.examSubType].filter(Boolean).join(' — '), RequestedProcedurePriority: row.urgency === 'ROUTINE' || !row.urgency ? 'ROUTINE' : 'STAT', status: row.status, requestId: row.id,
        hl7: query.format === 'hl7' ? buildOrm({ accession: row.id.replace(/-/g, '').slice(0, 16).toUpperCase(), patientId: row.patient.externalId ?? row.patient.id, lastName: row.patient.lastName, firstName: row.patient.firstName, birthDate: row.patient.dateOfBirth, sex, modality: DICOM_MODALITY[row.modality] ?? 'OT', procedure: row.bodyPart, scheduledAt: scheduled, facility: clinic?.name ?? 'AULIA' }, now) : undefined,
      };
    });
    return { generatedAt: now, items };
  }

  /** Imports analyser results: matched by specimen label (or request item id), saved as PENDING results to validate. */
  async importOru(message: string | undefined, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, LAB);
    if (!message || message.length > 500_000) throw new BadRequestException('Message HL7 requis (500 Ko au plus).');
    let orders;
    try { orders = parseOru(message); } catch (error) { throw new BadRequestException((error as Error).message); }
    const matched: Array<{ specimen: string; results: number }> = [];
    const unmatched: string[] = [];
    for (const order of orders) {
      const item = await this.prisma.labRequestItem.findFirst({
        where: { deletedAt: null, labRequest: { clinicId: actor.clinicId }, OR: [{ specimenLabel: order.specimen }, ...(/^[0-9a-f-]{36}$/i.test(order.specimen) ? [{ id: order.specimen }] : [])], status: { in: ['COLLECTED', 'RECEIVED', 'IN_ANALYSIS', 'TECHNICAL_VALIDATION'] } },
        select: { id: true, labRequestId: true, status: true },
      });
      if (!item) { unmatched.push(order.specimen); continue; }
      await this.prisma.$transaction(async (tx) => {
        for (const obs of order.observations) {
          await tx.labResult.create({ data: { labRequestId: item.labRequestId, labRequestItemId: item.id, resultCode: obs.code || obs.name, resultName: obs.name || obs.code, resultType: obs.numeric === null ? 'TEXT' : 'NUMERIC', resultStatus: 'PENDING', resultValue: obs.value, numericValue: obs.numeric, textValue: obs.numeric === null ? obs.value : null, units: obs.units, referenceRange: obs.range, interpretation: obs.flag && obs.flag !== 'N' ? obs.flag : null, reportedById: actor.id, comments: 'Importé de l’automate (HL7) : à valider techniquement.' } });
        }
        if (item.status !== 'TECHNICAL_VALIDATION') await tx.labRequestItem.update({ where: { id: item.id }, data: { status: 'TECHNICAL_VALIDATION', analysisStartedAt: new Date() } });
      });
      matched.push({ specimen: order.specimen, results: order.observations.length });
    }
    await this.prisma.auditTrail.create({ data: { actorId: actor.id, entity: 'LabResult', entityId: actor.clinicId, action: 'CREATE', after: { event: 'HL7_IMPORT', matched, unmatched } } });
    return { matched, unmatched };
  }
}
