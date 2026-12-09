import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, RoleSlug } from '@prisma/client';
import { AuthenticatedActor, ClinicContextService, OperationalClinicActor } from '../core/clinic-context.service';
import { clinicDate, clinicWallClockToUtc } from '../core/clinic-time';
import { PrismaService } from '../prisma/prisma.service';
import { DISCHARGE_MODES, DischargeMode, dischargeBlockers, isDischargeMode, NOTE_AUTHOR_ROLES, NOTE_KINDS, noteHash, NoteInput, validateNote, visitDue } from './inpatient-rules';

const READERS: RoleSlug[] = [RoleSlug.PHYSICIAN, RoleSlug.SURGEON, RoleSlug.ANESTHESIOLOGIST, RoleSlug.MIDWIFE, RoleSlug.MEDICAL_DIRECTOR, RoleSlug.NURSE];
const OPEN_STAY = ['ADMITTED', 'TRANSFERRED'] as const;
const DISCHARGE_DOCUMENTS = ['CR_SORTIE', 'ORDONNANCE_SORTIE', 'LETTRE_LIAISON', 'DECHARGE_CONTRE_AVIS'];
const author = { id: true, displayName: true, primaryRole: true, specialty: true } as const;

type Tx = Prisma.TransactionClient;
type StayForDischarge = { id: string; patientId: string; admittedAt: Date };

/**
 * Physician follow-up of inpatients: dated notes (daily visit, on-call note,
 * specialist opinion, addendum), the list of stays still waiting for today's
 * visit, and the documents each discharge mode requires.
 */
@Injectable()
export class InpatientCareService {
  constructor(private readonly prisma: PrismaService, private readonly clinicContext: ClinicContextService) {}

  private has(actor: OperationalClinicActor, roles: readonly string[]) {
    return roles.some((role) => actor.primaryRole === role || actor.roles.includes(role as RoleSlug));
  }
  private async reader(input?: AuthenticatedActor) {
    const actor = await this.clinicContext.requireOperationalActor(input);
    if (!this.has(actor, READERS)) throw new ForbiddenException('Dossier d’hospitalisation réservé aux soignants.');
    return actor;
  }

  reference() {
    return { noteKinds: NOTE_KINDS, dischargeModes: DISCHARGE_MODES };
  }

  private async stay(id: string, clinicId: string) {
    const stay = await this.prisma.hospitalization.findFirst({ where: { id, clinicId, deletedAt: null }, select: { id: true, patientId: true, status: true, admittedAt: true, physicianId: true, dischargedAt: true, spo2Scale2: true } });
    if (!stay) throw new NotFoundException('Hospitalisation introuvable.');
    return stay;
  }

  async notes(stayId: string, actorInput?: AuthenticatedActor) {
    const actor = await this.reader(actorInput);
    await this.stay(stayId, actor.clinicId);
    const rows = await this.prisma.inpatientProgressNote.findMany({ where: { clinicId: actor.clinicId, hospitalizationId: stayId }, orderBy: { writtenAt: 'desc' } });
    const authors = await this.prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((row) => row.authorId))] } }, select: author });
    const byId = new Map(authors.map((user) => [user.id, user]));
    const intact = (row: (typeof rows)[number]) => noteHash({ ...row, kind: row.kind as keyof typeof NOTE_KINDS, writtenAt: row.writtenAt.toISOString() }) === row.contentHash;
    return rows.map((row) => ({ ...row, kindLabel: NOTE_KINDS[row.kind as keyof typeof NOTE_KINDS] ?? row.kind, author: byId.get(row.authorId) ?? null, intact: intact(row) }));
  }

  /** Writes a note at server time, under the patient's workflow lock, on an open stay (an addendum also after discharge). */
  async write(stayId: string, input: NoteInput, actorInput?: AuthenticatedActor) {
    const actor = await this.reader(actorInput);
    if (!this.has(actor, NOTE_AUTHOR_ROLES)) throw new ForbiddenException('Les notes d’évolution sont rédigées par le médecin, le chirurgien, l’anesthésiste ou la sage-femme.');
    let note;
    try { note = validateNote(input); } catch (error) { throw new BadRequestException((error as Error).message); }
    const stay = await this.stay(stayId, actor.clinicId);
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${`patient-workflow:${actor.clinicId}:${stay.patientId}`}))`);
      const current = await tx.hospitalization.findFirst({ where: { id: stay.id, clinicId: actor.clinicId }, select: { status: true } });
      if (note.kind !== 'ADDENDUM' && !OPEN_STAY.includes(current?.status as (typeof OPEN_STAY)[number])) throw new ConflictException('Hospitalisation clôturée : seule une correction (addendum) reste possible.');
      if (note.correctsId) {
        const original = await tx.inpatientProgressNote.findFirst({ where: { id: note.correctsId, hospitalizationId: stay.id, clinicId: actor.clinicId }, select: { authorId: true } });
        if (!original) throw new NotFoundException('Note à corriger introuvable dans ce séjour.');
        if (original.authorId !== actor.id) throw new ForbiddenException('Seul l’auteur corrige sa note par un addendum.');
      }
      const writtenAt = new Date();
      const row = await tx.inpatientProgressNote.create({
        data: {
          clinicId: actor.clinicId, hospitalizationId: stay.id, patientId: stay.patientId, authorId: actor.id, authorRole: String(actor.primaryRole),
          ...note, writtenAt, contentHash: noteHash({ ...note, hospitalizationId: stay.id, authorId: actor.id, writtenAt: writtenAt.toISOString() }),
        },
      });
      await tx.auditTrail.create({ data: { actorId: actor.id, entity: 'InpatientProgressNote', entityId: row.id, action: 'CREATE', after: { hospitalizationId: stay.id, kind: note.kind } } });
      return row;
    });
  }

  /** Open stays of the physician (or all, for the medical director) not yet visited today. */
  async visitsDue(actorInput?: AuthenticatedActor, now = new Date()) {
    const actor = await this.reader(actorInput);
    const clinic = await this.prisma.clinic.findUnique({ where: { id: actor.clinicId }, select: { timezone: true } });
    const dayStart = clinicWallClockToUtc(clinicDate(now, clinic?.timezone || 'Africa/Lubumbashi'), 0, 0, clinic?.timezone || 'Africa/Lubumbashi');
    const director = this.has(actor, [RoleSlug.MEDICAL_DIRECTOR]);
    const stays = await this.prisma.hospitalization.findMany({
      where: { clinicId: actor.clinicId, status: { in: [...OPEN_STAY] }, deletedAt: null, ...(director || actor.primaryRole === RoleSlug.NURSE ? {} : { physicianId: actor.id }) },
      select: { id: true, admittedAt: true, bedNumber: true, admissionReason: true, physicianId: true, patient: { select: { id: true, firstName: true, lastName: true } }, ServiceUnit: { select: { name: true } } },
      orderBy: { admittedAt: 'asc' }, take: 500,
    });
    const last = stays.length ? await this.prisma.inpatientProgressNote.findMany({
      where: { clinicId: actor.clinicId, hospitalizationId: { in: stays.map((stay) => stay.id) }, kind: { in: ['VISITE', 'GARDE', 'AVIS_SPECIALISTE'] } },
      orderBy: { writtenAt: 'desc' }, distinct: ['hospitalizationId'], select: { hospitalizationId: true, writtenAt: true },
    }) : [];
    const lastByStay = new Map(last.map((row) => [row.hospitalizationId, row.writtenAt]));
    return stays.map((stay) => {
      const lastNoteAt = lastByStay.get(stay.id) ?? null;
      const days = Math.max(0, Math.floor((now.getTime() - stay.admittedAt.getTime()) / 86_400_000));
      return { ...stay, lastNoteAt, dayOfStay: days + 1, due: visitDue(lastNoteAt, dayStart, stay.admittedAt) };
    });
  }

  private async signedDischargeKinds(client: Tx | PrismaService, clinicId: string, stay: StayForDischarge) {
    const rows = await client.medicalDocument.findMany({
      where: {
        clinicId, patientId: stay.patientId, status: 'SIGNED', kind: { in: DISCHARGE_DOCUMENTS },
        OR: [{ hospitalizationId: stay.id }, { hospitalizationId: null, signedAt: { gte: stay.admittedAt } }],
      },
      select: { kind: true },
    });
    return new Set(rows.map((row) => row.kind));
  }

  private async deathRecorded(client: Tx | PrismaService, clinicId: string, patientId: string) {
    return Boolean(await client.patientDeathRecord.findFirst({ where: { clinicId, patientId }, select: { id: true } }));
  }

  /** What each discharge mode still needs for this stay, for the physician's screen. */
  async readiness(stayId: string, actorInput?: AuthenticatedActor) {
    const actor = await this.reader(actorInput);
    const stay = await this.stay(stayId, actor.clinicId);
    const signed = await this.signedDischargeKinds(this.prisma, actor.clinicId, stay);
    const death = await this.deathRecorded(this.prisma, actor.clinicId, stay.patientId);
    return {
      spo2Scale2: stay.spo2Scale2,
      signedDocuments: [...signed],
      modes: (Object.keys(DISCHARGE_MODES) as DischargeMode[]).map((mode) => ({
        mode, label: DISCHARGE_MODES[mode],
        missing: dischargeBlockers(mode, { signedKinds: signed, noDischargeTreatment: false, deathRecorded: death, reason: null }),
      })),
    };
  }

  /**
   * Called by the discharge transaction, after the patient lock: refuses a
   * discharge whose mode lacks its signed documents.
   */
  async assertDischargeAllowedInTx(tx: Tx, clinicId: string, stay: StayForDischarge, input: { mode?: unknown; reason: string; noDischargeTreatment?: boolean }): Promise<DischargeMode> {
    if (!isDischargeMode(input.mode)) throw new BadRequestException(`Mode de sortie obligatoire : ${Object.values(DISCHARGE_MODES).join(', ')}.`);
    const missing = dischargeBlockers(input.mode, {
      signedKinds: await this.signedDischargeKinds(tx, clinicId, stay),
      noDischargeTreatment: input.noDischargeTreatment === true,
      deathRecorded: input.mode === 'DECES' ? await this.deathRecorded(tx, clinicId, stay.patientId) : false,
      reason: input.reason,
    });
    if (missing.length) throw new BadRequestException(`Sortie impossible (${DISCHARGE_MODES[input.mode].toLowerCase()}) — il manque : ${missing.join(' ; ')}.`);
    return input.mode;
  }
}
