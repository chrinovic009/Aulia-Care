import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, RoleSlug } from '@prisma/client';
import { AuthenticatedActor, ClinicContextService } from '../core/clinic-context.service';
import { PrismaService } from '../prisma/prisma.service';
import { contentHash, DOCUMENT_KINDS, DocumentKind, documentNumber, isDocumentKind, STAY_DOCUMENT_KINDS, validateContent } from './document-rules';

const READERS: RoleSlug[] = [RoleSlug.PHYSICIAN, RoleSlug.SURGEON, RoleSlug.ANESTHESIOLOGIST, RoleSlug.MIDWIFE, RoleSlug.NURSE, RoleSlug.MEDICAL_DIRECTOR, RoleSlug.RECEPTIONIST, RoleSlug.ADMIN, RoleSlug.SUPER_ADMIN];
const patientBrief = { id: true, firstName: true, lastName: true, middleName: true, gender: true, dateOfBirth: true, address: true, profession: true } as const;

/**
 * Medical documents: certificates, sick leave, referral letters, discharge
 * reports, birth declarations to the civil registry and signed consents.
 * Signed with the author's identity at server time, numbered per year,
 * fingerprinted and never rewritten: a correction cancels and re-issues.
 */
@Injectable()
export class ClinicalDocumentsService {
  constructor(private readonly prisma: PrismaService, private readonly clinicContext: ClinicContextService) {}

  private async reader(input?: AuthenticatedActor) {
    const actor = await this.clinicContext.requireOperationalActor(input);
    if (!READERS.some((role) => actor.primaryRole === role || actor.roles.includes(role))) throw new ForbiddenException('Documents médicaux réservés au personnel soignant et à l’accueil.');
    return actor;
  }

  kinds() {
    return Object.entries(DOCUMENT_KINDS).map(([kind, value]) => ({ kind, label: value.label, roles: value.roles, required: value.required }));
  }

  async list(query: { patientId?: string; kind?: string }, actorInput?: AuthenticatedActor) {
    const actor = await this.reader(actorInput);
    const rows = await this.prisma.medicalDocument.findMany({
      where: { clinicId: actor.clinicId, ...(query.patientId ? { patientId: query.patientId } : {}), ...(isDocumentKind(query.kind) ? { kind: query.kind } : {}) },
      orderBy: { signedAt: 'desc' }, take: 200, include: { patient: { select: patientBrief } },
    });
    // Reception sees that a document exists (to hand it over) but not its clinical content.
    const clinical = actor.primaryRole !== RoleSlug.RECEPTIONIST;
    return rows.map((row) => (clinical ? row : { ...row, content: row.kind === 'DECLARATION_NAISSANCE' ? row.content : {} }));
  }

  async get(id: string, actorInput?: AuthenticatedActor) {
    const actor = await this.reader(actorInput);
    const row = await this.prisma.medicalDocument.findFirst({ where: { id, clinicId: actor.clinicId }, include: { patient: { select: patientBrief }, clinic: { select: { name: true, address: true, phone: true } } } });
    if (!row) throw new NotFoundException('Document introuvable.');
    const author = await this.prisma.user.findUnique({ where: { id: row.authorId }, select: { firstName: true, lastName: true, primaryRole: true } });
    const intact = contentHash({ kind: row.kind, number: row.number, patientId: row.patientId, signedAt: row.signedAt.toISOString(), authorId: row.authorId, content: row.content }) === row.contentHash;
    return { ...row, author, intact, label: isDocumentKind(row.kind) ? DOCUMENT_KINDS[row.kind].label : row.kind };
  }

  /** Suggested content from the record: discharge report from the stay, birth declaration from the newborn. */
  async prefill(kind: string, patientId: string, hospitalizationId: string | undefined, actorInput?: AuthenticatedActor) {
    const actor = await this.reader(actorInput);
    const patient = await this.prisma.patient.findFirst({ where: { id: patientId, clinicId: actor.clinicId }, select: { ...patientBrief, mother: { select: { firstName: true, lastName: true, middleName: true, dateOfBirth: true, address: true } } } });
    if (!patient) throw new NotFoundException('Patient introuvable.');
    if (kind === 'CR_SORTIE') {
      const stay = await this.prisma.hospitalization.findFirst({ where: { clinicId: actor.clinicId, patientId, deletedAt: null, ...(hospitalizationId ? { id: hospitalizationId } : {}) }, orderBy: { admittedAt: 'desc' }, include: { ServiceUnit: { select: { name: true } } } });
      if (!stay) throw new NotFoundException('Aucune hospitalisation pour ce patient.');
      const until = stay.dischargedAt ?? new Date();
      const [diagnoses, prescriptions] = await Promise.all([
        this.prisma.diagnosis.findMany({ where: { patientId, deletedAt: null, recordedAt: { gte: stay.admittedAt, lte: until } }, select: { code: true, description: true } }),
        this.prisma.prescription.findMany({ where: { patientId, clinicId: actor.clinicId, createdAt: { gte: stay.admittedAt, lte: until } }, select: { lineItems: { where: { deletedAt: null }, select: { dosage: true, frequency: true, durationDays: true, medication: { select: { name: true } } } } } }),
      ]);
      return {
        hospitalizationId: stay.id, service: stay.ServiceUnit?.name ?? '', dateEntree: stay.admittedAt.toISOString(), dateSortie: stay.dischargedAt?.toISOString() ?? '',
        motifAdmission: stay.admissionReason, modeSortie: stay.dischargeReason ?? '',
        diagnosticPrincipal: diagnoses[0] ? `${diagnoses[0].code ? `${diagnoses[0].code} ` : ''}${diagnoses[0].description}` : '',
        diagnosticsAssocies: diagnoses.slice(1).map((row) => `${row.code ? `${row.code} ` : ''}${row.description}`).join('; '),
        traitementsRecus: prescriptions.flatMap((row) => row.lineItems.map((line) => `${line.medication.name} ${line.dosage} (${line.frequency.toLowerCase()})`)).join('; '),
        resume: (await this.prisma.inpatientProgressNote.findMany({ where: { clinicId: actor.clinicId, hospitalizationId: stay.id }, orderBy: { writtenAt: 'asc' }, select: { writtenAt: true, assessment: true } }))
          .map((note) => `${note.writtenAt.toISOString().slice(0, 10)} : ${note.assessment}`).join('\n'),
        traitementSortie: '', suivi: '',
      };
    }
    if (kind === 'DECLARATION_NAISSANCE') {
      const mother = patient.mother;
      return {
        nomEnfant: [patient.lastName, patient.middleName, patient.firstName].filter(Boolean).join(' '), sexe: patient.gender?.toUpperCase().startsWith('F') ? 'F' : 'M', dateHeure: patient.dateOfBirth.toISOString(),
        lieu: (await this.prisma.clinic.findUnique({ where: { id: actor.clinicId }, select: { name: true } }))?.name ?? '',
        nomMere: mother ? [mother.lastName, mother.middleName, mother.firstName].filter(Boolean).join(' ') : '', dateNaissanceMere: mother?.dateOfBirth.toISOString() ?? '', adresse: mother?.address ?? '', nomPere: '',
      };
    }
    if (kind === 'ORDONNANCE_SORTIE' || kind === 'DECHARGE_CONTRE_AVIS') {
      const stay = await this.prisma.hospitalization.findFirst({ where: { clinicId: actor.clinicId, patientId, deletedAt: null, ...(hospitalizationId ? { id: hospitalizationId } : {}) }, orderBy: { admittedAt: 'desc' }, select: { id: true } });
      if (!stay) throw new NotFoundException('Aucune hospitalisation pour ce patient.');
      return kind === 'ORDONNANCE_SORTIE' ? { hospitalizationId: stay.id, lignes: '' } : { hospitalizationId: stay.id, risquesExpliques: '', signataireNom: '', signataireQualite: 'Patient', modeSignature: 'ELECTRONIQUE' };
    }
    return {};
  }

  async create(input: { kind?: string; patientId?: string; content?: Record<string, unknown> }, actorInput?: AuthenticatedActor, now = new Date()) {
    const actor = await this.reader(actorInput);
    if (!isDocumentKind(input.kind)) throw new BadRequestException('Type de document inconnu.');
    const kind: DocumentKind = input.kind;
    const allowed = DOCUMENT_KINDS[kind].roles as readonly string[];
    if (!allowed.includes(actor.primaryRole) && !actor.roles.some((role) => allowed.includes(role))) throw new ForbiddenException(`${DOCUMENT_KINDS[kind].label} : signature réservée à ${allowed.join(', ').toLowerCase()}.`);
    const patient = await this.prisma.patient.findFirst({ where: { id: String(input.patientId ?? ''), clinicId: actor.clinicId }, select: { id: true } });
    if (!patient) throw new BadRequestException('Patient introuvable dans l’établissement.');
    let content: Record<string, string | number | boolean>;
    try { content = validateContent(kind, input.content ?? {}); } catch (error) { throw new BadRequestException((error as Error).message); }
    let hospitalizationId: string | null = null;
    // Stay documents (and a referral letter written for a stay) are linked to it: the discharge checks them.
    if (STAY_DOCUMENT_KINDS.includes(kind) || (kind === 'LETTRE_LIAISON' && content.hospitalizationId)) {
      const stay = await this.prisma.hospitalization.findFirst({ where: { id: String(content.hospitalizationId), patientId: patient.id, clinicId: actor.clinicId }, select: { id: true } });
      if (!stay) throw new BadRequestException('Hospitalisation introuvable pour ce patient.');
      hospitalizationId = stay.id;
    }
    const year = now.getFullYear();
    const prefix = `${DOCUMENT_KINDS[kind].prefix}-${year}-`;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const last = await this.prisma.medicalDocument.findFirst({ where: { clinicId: actor.clinicId, number: { startsWith: prefix } }, orderBy: { number: 'desc' }, select: { number: true } });
      const number = documentNumber(kind, year, (last ? Number(last.number.slice(prefix.length)) : 0) + 1 + attempt);
      const signedAt = now;
      const hash = contentHash({ kind, number, patientId: patient.id, signedAt: signedAt.toISOString(), authorId: actor.id, content });
      try {
        const row = await this.prisma.medicalDocument.create({ data: { clinicId: actor.clinicId, patientId: patient.id, kind, number, content: content as Prisma.InputJsonValue, contentHash: hash, hospitalizationId, authorId: actor.id, authorRole: actor.primaryRole, signedAt } });
        await this.prisma.auditTrail.create({ data: { actorId: actor.id, entity: 'MedicalDocument', entityId: row.id, action: 'CREATE', after: { kind, number, patientId: patient.id, contentHash: hash } } });
        return row;
      } catch (error) {
        if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) throw error;
      }
    }
    throw new ConflictException('Numérotation concurrente : réessayez.');
  }

  async cancel(id: string, reason: string | undefined, actorInput?: AuthenticatedActor) {
    const actor = await this.reader(actorInput);
    const row = await this.prisma.medicalDocument.findFirst({ where: { id, clinicId: actor.clinicId } });
    if (!row) throw new NotFoundException('Document introuvable.');
    if (row.status === 'CANCELLED') throw new ConflictException('Document déjà annulé.');
    if (row.authorId !== actor.id && actor.primaryRole !== RoleSlug.MEDICAL_DIRECTOR) throw new ForbiddenException('Seul l’auteur ou le médecin directeur annule un document.');
    const text = reason?.trim();
    if (!text) throw new BadRequestException('Motif d’annulation requis.');
    const updated = await this.prisma.medicalDocument.update({ where: { id }, data: { status: 'CANCELLED', cancelledAt: new Date(), cancelledById: actor.id, cancelReason: text.slice(0, 1000) } });
    await this.prisma.auditTrail.create({ data: { actorId: actor.id, entity: 'MedicalDocument', entityId: id, action: 'UPDATE', after: { event: 'CANCELLED', reason: text } } });
    return updated;
  }
}
