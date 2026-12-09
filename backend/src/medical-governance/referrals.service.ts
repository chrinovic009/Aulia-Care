import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { CareEpisodeStatus, HospitalizationStatus, PatientWorkflowStatus, Prisma } from '@prisma/client';
import { AuditLedgerService } from '../audit/audit-ledger.service';
import { chargeInvoiceToSubscription } from '../billing/subscription-coverage';
import { ClinicContextService } from '../core/clinic-context.service';
import { PatientWorkflowService } from '../core/patient-workflow.service';
import { currentRequestContext } from '../core/request-context';
import { ConsultationsService } from '../consultations/consultations.service';
import { NotificationsService } from '../notifications/notifications.service';
import { OnCallService } from '../on-call/on-call.service';
import { PrismaService } from '../prisma/prisma.service';
import { StaffAvailabilityService } from '../staffing/staff-availability.service';
import { DecisionDto, ReferralDto } from './governance.dto';
import {
  canonicalTarget, canTake, CONSULTING_PROFESSIONS, decisionAllowed, escalationDue, isReferralKind, isReferralProfession, opinionHash,
  practisedSpecialty, PROFESSION_LABELS, REFERRAL_KINDS, REFERRAL_PROFESSIONS, unavailabilityBlocks, urgentEscalationMinutes,
} from './referral-rules';

type Tx = Prisma.TransactionClient;
type Actor = { id: string; clinicId: string; primaryRole: string | null; specialty: string | null; displayName: string | null };

const OPEN_STAY: HospitalizationStatus[] = ['ADMITTED', 'TRANSFERRED'];
const OPEN_EPISODE: CareEpisodeStatus[] = ['PLANNED', 'IN_PROGRESS', 'ON_HOLD'];
const SPECIALIST_FEE = ['consultation specialiste - reception', 'consultation spécialiste - réception'];
const person = { id: true, displayName: true, primaryRole: true, specialty: true } as const;

/**
 * Specialist requests: opinion or orientation, addressed to a named
 * clinician or to a specialty, from a consultation, a hospital stay or a
 * care-unit episode. The source record is never rewritten; an opinion is
 * complete only once its author has signed it (his consultation for a
 * physician, the opinion itself for the other professions).
 */
@Injectable()
export class ReferralsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ReferralsService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly clinicContext: ClinicContextService,
    private readonly consultations: ConsultationsService,
    private readonly ledger: AuditLedgerService,
    private readonly patientWorkflow: PatientWorkflowService,
    @Optional() private readonly notifications?: NotificationsService,
    @Optional() private readonly onCall?: OnCallService,
    @Optional() private readonly availability?: StaffAvailabilityService,
  ) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test' || process.env.AULIA_REFERRAL_ESCALATION === 'off') return;
    const run = () => this.escalateOverdue().catch((error) => this.logger.warn(`Escalade des avis urgents : ${(error as Error).message}`));
    this.timer = setInterval(run, 60_000);
    this.timer.unref?.();
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  private async actor(userId: string): Promise<Actor> {
    const operational = await this.clinicContext.requireOperationalActor({ userId });
    const user = await this.prisma.user.findFirst({ where: { id: operational.id, clinicId: operational.clinicId }, select: { specialty: true, displayName: true } });
    return { id: operational.id, clinicId: operational.clinicId, primaryRole: operational.primaryRole, specialty: user?.specialty ?? null, displayName: user?.displayName ?? null };
  }
  private professional(actor: Actor) {
    if (!isReferralProfession(actor.primaryRole)) throw new ForbiddenException('Les demandes d’avis sont réservées aux médecins, chirurgiens, anesthésistes et sages-femmes.');
    return actor;
  }
  private lock(tx: Tx, clinicId: string, patientId: string) {
    return tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${`patient-workflow:${clinicId}:${patientId}`}))`);
  }
  private notify(recipientIds: string[], data: { title: string; message: string; urgent: boolean; referralId: string; patientId?: string }) {
    if (!this.notifications) return Promise.resolve();
    return Promise.all([...new Set(recipientIds)].map((recipientId) => this.notifications!.createAndEmit({
      recipientId, type: data.urgent ? 'ALERT' : 'TASK', priority: data.urgent ? 'HIGH' : 'MEDIUM', title: data.title, message: data.message,
      relatedEntity: 'referral', relatedId: data.referralId,
    }).catch((error: unknown) => this.logger.warn(`Notification d’avis : ${(error as Error).message}`)))).then(() => undefined);
  }

  /** Clinicians of the referral professions who practise `specialty`, except `exceptId`. */
  private async practitioners(clinicId: string, specialty: string, exceptId: string, client: Pick<PrismaService, 'user'> = this.prisma) {
    const users = await client.user.findMany({ where: { clinicId, status: 'ACTIVE', deletedAt: null, primaryRole: { in: [...REFERRAL_PROFESSIONS] }, id: { not: exceptId } }, select: person });
    return users.filter((user) => practisedSpecialty(user) === specialty);
  }

  /** Who can receive a request: clinicians and specialties, with who is on duty now. */
  async targets(userId: string) {
    const actor = this.professional(await this.actor(userId));
    const users = await this.prisma.user.findMany({ where: { clinicId: actor.clinicId, status: 'ACTIVE', deletedAt: null, primaryRole: { in: [...REFERRAL_PROFESSIONS] }, id: { not: actor.id } }, select: person, orderBy: { displayName: 'asc' } });
    const states = this.availability ? await this.availability.availability(users.map((user) => user.id), actor.clinicId) : new Map();
    const clinicians = users.map((user) => {
      const state = states.get(user.id);
      return { id: user.id, displayName: user.displayName, primaryRole: user.primaryRole, profession: PROFESSION_LABELS[user.primaryRole as keyof typeof PROFESSION_LABELS] ?? user.primaryRole, specialty: practisedSpecialty(user), available: state ? state.available || state.reason === 'NOT_STAFF' : true, availabilityLabel: state && !state.available && state.reason !== 'NOT_STAFF' ? state.label : null };
    }).filter((user) => user.specialty);
    const bySpecialty = new Map<string, { specialty: string; count: number; available: number }>();
    for (const user of clinicians) {
      const row = bySpecialty.get(user.specialty!) ?? { specialty: user.specialty!, count: 0, available: 0 };
      row.count += 1; if (user.available) row.available += 1;
      bySpecialty.set(user.specialty!, row);
    }
    return { kinds: REFERRAL_KINDS, clinicians, specialties: [...bySpecialty.values()].sort((a, b) => a.specialty.localeCompare(b.specialty)), escalationMinutes: urgentEscalationMinutes() };
  }

  /** The patient's open encounters from which this clinician may send a request. */
  async sources(userId: string, patientId: string) {
    const actor = this.professional(await this.actor(userId));
    const [consultations, stays, episodes] = await Promise.all([
      this.prisma.consultation.findMany({ where: { clinicId: actor.clinicId, patientId, providerId: actor.id, deletedAt: null, status: { in: ['DRAFT', 'IN_PROGRESS', 'FINALIZED'] } }, select: { id: true, status: true, createdAt: true, chiefComplaint: true }, orderBy: { createdAt: 'desc' }, take: 5 }),
      this.prisma.hospitalization.findMany({ where: { clinicId: actor.clinicId, patientId, deletedAt: null, status: { in: OPEN_STAY } }, select: { id: true, admittedAt: true, admissionReason: true, physicianId: true } }),
      this.prisma.careEpisode.findMany({ where: { clinicId: actor.clinicId, patientId, status: { in: OPEN_EPISODE }, responsibleUserId: actor.id }, select: { id: true, reason: true, startedAt: true, careUnit: { select: { name: true } } } }),
    ]);
    return { consultations, stays, episodes };
  }

  async create(userId: string, dto: ReferralDto) {
    const actor = this.professional(await this.actor(userId));
    const sources = [dto.consultationId, dto.hospitalizationId, dto.careEpisodeId].filter(Boolean);
    if (sources.length !== 1) throw new BadRequestException('Indiquez la consultation, le séjour ou l’épisode de soins d’où part la demande.');
    if (Boolean(dto.recipientId) === Boolean(dto.targetSpecialty)) throw new BadRequestException('Adressez la demande soit à un clinicien précis, soit à une spécialité.');
    const kind = dto.kind ?? 'AVIS';
    if (!isReferralKind(kind)) throw new BadRequestException('Type de demande inconnu.');
    if (kind === 'ORIENTATION' && dto.hospitalizationId) throw new BadRequestException('Un patient hospitalisé n’est pas orienté : demandez un avis ; le changement de médecin du séjour se fait dans l’hospitalisation.');
    const targetSpecialty = dto.targetSpecialty ? canonicalTarget(dto.targetSpecialty) : null;
    if (dto.targetSpecialty && !targetSpecialty) throw new BadRequestException('Spécialité inconnue.');

    const { referral, notifyIds, created } = await this.prisma.$transaction(async (tx) => {
      let patientId: string; let sourceKind: 'CONSULTATION' | 'SEJOUR' | 'EPISODE';
      if (dto.consultationId) {
        const source = await tx.consultation.findFirst({ where: { id: dto.consultationId, providerId: actor.id, clinicId: actor.clinicId, deletedAt: null, status: { in: ['DRAFT', 'IN_PROGRESS', 'FINALIZED'] } }, select: { patientId: true } });
        if (!source) throw new ForbiddenException('Consultation source non autorisée.');
        patientId = source.patientId; sourceKind = 'CONSULTATION';
      } else if (dto.hospitalizationId) {
        const stay = await tx.hospitalization.findFirst({ where: { id: dto.hospitalizationId, clinicId: actor.clinicId, deletedAt: null }, select: { patientId: true, status: true, physicianId: true } });
        if (!stay) throw new NotFoundException('Séjour introuvable.');
        if (!OPEN_STAY.includes(stay.status)) throw new BadRequestException('Le séjour est clos.');
        const follows = stay.physicianId === actor.id || (await tx.inpatientProgressNote.count({ where: { clinicId: actor.clinicId, hospitalizationId: dto.hospitalizationId, authorId: actor.id } })) > 0;
        if (!follows) throw new ForbiddenException('Seul un clinicien qui suit ce séjour (médecin du séjour ou auteur d’une note) demande un avis pour lui.');
        patientId = stay.patientId; sourceKind = 'SEJOUR';
      } else {
        const episode = await tx.careEpisode.findFirst({ where: { id: dto.careEpisodeId, clinicId: actor.clinicId, status: { in: OPEN_EPISODE }, responsibleUserId: actor.id }, select: { patientId: true } });
        if (!episode) throw new ForbiddenException('Épisode de soins ouvert introuvable ou dont vous n’êtes pas responsable.');
        patientId = episode.patientId; sourceKind = 'EPISODE';
      }
      await this.lock(tx, actor.clinicId, patientId);

      const existing = await tx.consultationReferral.findUnique({ where: { senderId_operationId: { senderId: actor.id, operationId: dto.operationId } } });
      if (existing) {
        const same = existing.patientId === patientId && existing.question === dto.question && existing.urgency === dto.urgency && existing.kind === kind
          && (existing.recipientId ?? null) === (dto.recipientId ?? null) && (existing.targetSpecialty ?? null) === (dto.recipientId ? existing.targetSpecialty : targetSpecialty);
        if (!same) throw new ConflictException('Identifiant de demande réutilisé.');
        return { referral: existing, notifyIds: [] as string[], created: false };
      }

      let notifyIds: string[];
      let target: string | null = targetSpecialty;
      if (dto.recipientId) {
        if (dto.recipientId === actor.id) throw new ForbiddenException('On ne s’adresse pas une demande à soi-même.');
        const recipient = await tx.user.findFirst({ where: { id: dto.recipientId, clinicId: actor.clinicId, status: 'ACTIVE', deletedAt: null }, select: person });
        if (!recipient || !isReferralProfession(recipient.primaryRole) || !practisedSpecialty(recipient)) throw new ForbiddenException('Destinataire non autorisé ou spécialité non renseignée.');
        const state = this.availability ? await this.availability.isAvailable(recipient.id, actor.clinicId) : null;
        if (state && !state.available && unavailabilityBlocks(state.reason, dto.urgency)) {
          throw new BadRequestException(`${recipient.displayName ?? 'Ce clinicien'} n’est pas disponible (${state.label}). Adressez la demande à la spécialité « ${practisedSpecialty(recipient)} » : le premier spécialiste disponible la prendra.`);
        }
        target = practisedSpecialty(recipient);
        notifyIds = [recipient.id];
      } else {
        const pool = await this.practitioners(actor.clinicId, targetSpecialty!, actor.id, tx);
        if (!pool.length) throw new BadRequestException(`Aucun clinicien de la spécialité « ${targetSpecialty} » dans l’établissement.`);
        notifyIds = pool.map((user) => user.id);
      }
      const referral = await tx.consultationReferral.create({
        data: {
          clinicId: actor.clinicId, patientId, kind, sourceKind,
          sourceConsultationId: dto.consultationId ?? null, hospitalizationId: dto.hospitalizationId ?? null, careEpisodeId: dto.careEpisodeId ?? null,
          senderId: actor.id, senderRole: actor.primaryRole, recipientId: dto.recipientId ?? null, targetSpecialty: target,
          question: dto.question, urgency: dto.urgency, operationId: dto.operationId,
        },
      });
      await tx.auditTrail.create({ data: { actorId: actor.id, entity: 'ConsultationReferral', entityId: referral.id, action: 'CREATE', after: { kind, sourceKind, recipientId: referral.recipientId, targetSpecialty: target, urgency: dto.urgency } } });
      return { referral, notifyIds, created: true };
    });

    if (created) {
      const urgent = dto.urgency === 'URGENT';
      const what = kind === 'ORIENTATION' ? 'Orientation' : 'Demande d’avis';
      await this.notify(notifyIds, {
        title: `${urgent ? 'URGENT — ' : ''}${what} de ${actor.displayName ?? 'un confrère'}`,
        message: `${referral.recipientId ? '' : `Adressée à la spécialité « ${referral.targetSpecialty} » : le premier disponible la prend. `}${dto.question.slice(0, 300)}`,
        urgent, referralId: referral.id,
      });
    }
    return referral;
  }

  async list(userId: string) {
    const actor = await this.actor(userId);
    const mySpecialty = isReferralProfession(actor.primaryRole) ? practisedSpecialty(actor) : null;
    const rows = await this.prisma.consultationReferral.findMany({
      where: { clinicId: actor.clinicId, OR: [{ senderId: actor.id }, { recipientId: actor.id }, ...(mySpecialty ? [{ recipientId: null, targetSpecialty: mySpecialty, status: 'REQUESTED' }] : [])] },
      include: { patient: { select: { firstName: true, lastName: true } }, sender: { select: person }, recipient: { select: person } },
      orderBy: [{ createdAt: 'desc' }], take: 300,
    });
    const context = currentRequestContext();
    if (!context) throw new ForbiddenException('Contexte de lecture requis.');
    for (const row of rows) await this.ledger.recordRead(context, 'ConsultationReferral', row.id);
    return rows.map((row) => ({
      ...row,
      kindLabel: REFERRAL_KINDS[row.kind as keyof typeof REFERRAL_KINDS] ?? row.kind,
      canTake: row.status === 'REQUESTED' && canTake(row, actor),
      signsOnRequest: Boolean(row.recipient && !CONSULTING_PROFESSIONS.includes(row.recipient.primaryRole as never)),
    }));
  }

  /** The source encounter, read-only, for the sender, the recipient or a specialist who may take the request. */
  async source(userId: string, referralId: string) {
    const actor = await this.actor(userId);
    const ref = await this.prisma.consultationReferral.findFirst({ where: { id: referralId, clinicId: actor.clinicId } });
    if (!ref || !(ref.senderId === actor.id || ref.recipientId === actor.id || (ref.status === 'REQUESTED' && canTake(ref, actor)))) throw new ForbiddenException();
    const context = currentRequestContext();
    if (!context) throw new ForbiddenException();
    if (ref.sourceConsultationId) {
      const source = await this.prisma.consultation.findFirst({ where: { id: ref.sourceConsultationId, clinicId: actor.clinicId, patientId: ref.patientId, deletedAt: null }, select: { id: true, status: true, chiefComplaint: true, diagnosis: true, clinicalSummary: true, updatedAt: true, provider: { select: { displayName: true } } } });
      if (!source) throw new NotFoundException();
      await this.ledger.recordRead(context, 'Consultation', source.id);
      return { kind: 'CONSULTATION', ...source };
    }
    if (ref.hospitalizationId) {
      const stay = await this.prisma.hospitalization.findFirst({ where: { id: ref.hospitalizationId, clinicId: actor.clinicId }, select: { id: true, admittedAt: true, admissionReason: true, status: true, bedNumber: true } });
      if (!stay) throw new NotFoundException();
      const notes = await this.prisma.inpatientProgressNote.findMany({ where: { clinicId: actor.clinicId, hospitalizationId: stay.id }, orderBy: { writtenAt: 'desc' }, take: 3, select: { writtenAt: true, assessment: true, plan: true } });
      await this.ledger.recordRead(context, 'Hospitalization', stay.id);
      return { kind: 'SEJOUR', id: stay.id, status: stay.status, chiefComplaint: stay.admissionReason, diagnosis: notes[0]?.assessment ?? null, clinicalSummary: notes.map((note) => `${note.writtenAt.toISOString().slice(0, 16).replace('T', ' ')} — ${note.assessment}\nConduite : ${note.plan}`).join('\n\n') || null, admittedAt: stay.admittedAt };
    }
    const episode = await this.prisma.careEpisode.findFirst({ where: { id: ref.careEpisodeId ?? '', clinicId: actor.clinicId }, select: { id: true, status: true, reason: true, stage: true, startedAt: true, careUnit: { select: { name: true } } } });
    if (!episode) throw new NotFoundException();
    await this.ledger.recordRead(context, 'CareEpisode', episode.id);
    return { kind: 'EPISODE', id: episode.id, status: episode.status, chiefComplaint: episode.reason, diagnosis: null, clinicalSummary: `${episode.careUnit.name}${episode.stage ? ` · étape ${episode.stage}` : ''}`, startedAt: episode.startedAt };
  }

  async decide(userId: string, referralId: string, dto: DecisionDto, now = new Date()) {
    const actor = await this.actor(userId);
    const response = dto.response?.trim() || null;
    const outcome = await this.prisma.$transaction(async (tx) => {
      const item = await tx.consultationReferral.findFirst({ where: { id: referralId, clinicId: actor.clinicId } });
      if (!item) throw new NotFoundException();
      await this.lock(tx, actor.clinicId, item.patientId);
      const allowedActor = dto.action === 'CANCEL' ? item.senderId === actor.id : dto.action === 'ACCEPT' ? canTake(item, actor) : item.recipientId === actor.id;
      if (!allowedActor) throw new ForbiddenException();
      if (!decisionAllowed(item.status, dto.action)) throw new BadRequestException('Cette demande ne peut plus être modifiée dans cet état.');
      if (item.version !== dto.version) throw new ConflictException('La demande a changé : actualisez.');
      if (['REJECT', 'CANCEL', 'COMPLETE'].includes(dto.action) && !response) throw new BadRequestException('Motif ou réponse requis.');

      const data: Prisma.ConsultationReferralUncheckedUpdateManyInput = { response, version: { increment: 1 } };
      if (dto.action === 'ACCEPT') {
        Object.assign(data, { status: 'ACCEPTED', recipientId: actor.id, acceptedAt: now });
        if (item.kind === 'ORIENTATION') Object.assign(data, await this.billOrientation(tx, item, actor));
      } else if (dto.action === 'REJECT') {
        data.status = 'REJECTED';
      } else if (dto.action === 'CANCEL') {
        data.status = 'CANCELLED';
        if (item.invoiceId) data.billingNote = await this.cancelOrientationInvoice(tx, item.invoiceId, actor.clinicId);
      } else {
        const consults = CONSULTING_PROFESSIONS.includes(actor.primaryRole as never);
        if (consults) {
          const consultation = await tx.consultation.findFirst({ where: { id: item.recipientConsultationId || '', providerId: actor.id, patientId: item.patientId, status: 'FINALIZED', deletedAt: null } });
          if (!consultation) throw new BadRequestException('Signez votre consultation avant de répondre.');
        } else {
          if (response!.length < 10) throw new BadRequestException('Rédigez votre avis (10 caractères au moins) : il est signé tel quel.');
          Object.assign(data, { responseSignedAt: now, responseHash: opinionHash({ referralId: item.id, signerId: actor.id, response: response!, signedAt: now.toISOString() }) });
        }
        data.status = 'COMPLETED';
      }
      const updated = await tx.consultationReferral.updateMany({ where: { id: item.id, version: item.version, status: item.status }, data });
      if (updated.count !== 1) throw new ConflictException('La demande a changé : actualisez.');
      await tx.auditTrail.create({ data: { actorId: actor.id, entity: 'ConsultationReferral', entityId: item.id, action: 'UPDATE', after: { action: dto.action, status: data.status ?? item.status } } });
      return { item, status: data.status as string };
    });

    const { item } = outcome;
    const result = await this.prisma.consultationReferral.findUniqueOrThrow({ where: { id: item.id } });
    // A physician who takes an orientation finds the patient in his own list straight away.
    if (dto.action === 'ACCEPT' && item.kind === 'ORIENTATION' && CONSULTING_PROFESSIONS.includes(actor.primaryRole as never)) {
      await this.consultations.openForPatient({ patientId: item.patientId, chiefComplaint: item.question, referralId: item.id }, actor.id)
        .catch((error: unknown) => this.logger.warn(`Ouverture de la consultation d’orientation : ${(error as Error).message}`));
    }
    const who = actor.displayName ?? 'Le spécialiste';
    const messages: Record<string, [string[], string]> = {
      ACCEPT: [[item.senderId], `${who} a pris votre demande${item.kind === 'ORIENTATION' ? ' : le patient est orienté vers lui.' : '.'}`],
      REJECT: [[item.senderId], `${who} a refusé votre demande : ${response}`],
      COMPLETE: [[item.senderId], `${who} a transmis sa réponse signée.`],
      CANCEL: [item.recipientId ? [item.recipientId] : [], `La demande d’avis a été annulée : ${response}`],
    };
    const [recipients, message] = messages[dto.action];
    await this.notify(recipients, { title: 'Avis spécialisé', message, urgent: false, referralId: item.id });
    return this.prisma.consultationReferral.findUniqueOrThrow({ where: { id: result.id } });
  }

  /**
   * The specialist fee of an orientation, at the price fixed by the
   * administration ("Consultation spécialiste"). No price set: no invoice,
   * and the request says so — the software never invents a tariff.
   */
  private async billOrientation(tx: Tx, item: { id: string; patientId: string; targetSpecialty: string | null }, actor: Actor) {
    const service = await tx.service.findFirst({
      where: { clinicId: actor.clinicId, active: true, OR: SPECIALIST_FEE.map((name) => ({ name: { equals: name, mode: 'insensitive' as const } })) },
      select: { id: true, tarifs: { where: { actif: true }, orderBy: { dateDebut: 'desc' }, take: 1, select: { prix: true } } },
    });
    const price = service?.tarifs[0] ? Number(service.tarifs[0].prix) : null;
    if (!service || !price || price <= 0) return { billingNote: 'Tarif « consultation spécialiste » non fixé par l’administration : aucune facture émise.' };
    const label = `Consultation spécialisée — ${item.targetSpecialty ?? practisedSpecialty(actor) ?? 'spécialiste'} (orientation)`;
    const invoice = await tx.invoice.create({
      data: { clinicId: actor.clinicId, patientId: item.patientId, issuedById: actor.id, type: 'SERVICE', status: 'PENDING', totalAmount: price, balanceDue: price, remarks: `ConsultationReferral:${item.id} - ${label}` },
      select: { id: true },
    });
    await tx.invoiceLine.create({ data: { invoiceId: invoice.id, serviceId: service.id, label, quantity: 1, unitPrice: price, totalAmount: price } });
    await chargeInvoiceToSubscription(tx, item.patientId, actor.clinicId, invoice.id, label, price, service.id);
    // Best effort: the patient's next step is the cashier (a hospitalised or busy patient keeps his status).
    await this.patientWorkflow.projectStatus(tx, item.patientId, PatientWorkflowStatus.EN_ATTENTE_DE_PAIEMENT, actor.clinicId).catch(() => undefined);
    return { invoiceId: invoice.id, billingNote: null };
  }

  private async cancelOrientationInvoice(tx: Tx, invoiceId: string, clinicId: string) {
    const invoice = await tx.invoice.findFirst({ where: { id: invoiceId, clinicId }, select: { status: true, totalAmount: true, balanceDue: true } });
    if (!invoice || invoice.status === 'CANCELLED') return null;
    const untouched = invoice.status === 'PENDING' && Number(invoice.balanceDue) === Number(invoice.totalAmount);
    if (!untouched) return 'Demande annulée après paiement : le remboursement se traite à la caisse.';
    await tx.invoice.update({ where: { id: invoiceId }, data: { status: 'CANCELLED', balanceDue: 0 } });
    return 'Facture d’orientation annulée (non payée).';
  }

  async open(userId: string, referralId: string) {
    const actor = await this.actor(userId);
    if (!CONSULTING_PROFESSIONS.includes(actor.primaryRole as never)) throw new ForbiddenException('Votre avis se signe directement sur la demande.');
    const ref = await this.prisma.consultationReferral.findFirst({ where: { id: referralId, clinicId: actor.clinicId, recipientId: actor.id, status: 'ACCEPTED' } });
    if (!ref) throw new ForbiddenException();
    return this.consultations.openForPatient({ patientId: ref.patientId, chiefComplaint: ref.question, referralId }, actor.id);
  }

  /**
   * Urgent requests nobody took within the delay: the on-call clinicians
   * (on site first) and the sender are alerted, once.
   */
  async escalateOverdue(now = new Date()) {
    const minutes = urgentEscalationMinutes();
    const due = await this.prisma.consultationReferral.findMany({
      where: { urgency: 'URGENT', status: 'REQUESTED', escalatedAt: null, createdAt: { lte: new Date(now.getTime() - minutes * 60_000) } },
      select: { id: true, clinicId: true, senderId: true, recipientId: true, targetSpecialty: true, question: true, urgency: true, status: true, createdAt: true, escalatedAt: true },
      take: 200,
    });
    let count = 0;
    for (const item of due) {
      if (!escalationDue(item, now, minutes)) continue;
      const claimed = await this.prisma.consultationReferral.updateMany({ where: { id: item.id, status: 'REQUESTED', escalatedAt: null }, data: { escalatedAt: now } });
      if (claimed.count !== 1) continue;
      count += 1;
      const onCall = this.onCall ? await this.onCall.onCallUserIds(item.clinicId, now) : { onSite: [], all: [] };
      const targets = (onCall.onSite.length ? onCall.onSite : onCall.all).filter((id) => id !== item.senderId);
      await this.notify(targets, { title: 'URGENT — avis non pris', message: `Demande urgente non prise depuis ${minutes} min (${item.targetSpecialty ?? 'spécialiste'}) : ${item.question.slice(0, 200)}`, urgent: true, referralId: item.id });
      await this.notify([item.senderId], { title: 'Avis urgent non pris', message: targets.length ? `Personne n’a pris votre demande en ${minutes} min : le médecin de garde a été alerté.` : `Personne n’a pris votre demande en ${minutes} min et aucun médecin n’est de garde : appelez directement.`, urgent: true, referralId: item.id });
    }
    return count;
  }
}
