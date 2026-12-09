import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, RoleSlug } from '@prisma/client';
import { AuthenticatedActor, ClinicContextService } from '../core/clinic-context.service';
import { PrismaService } from '../prisma/prisma.service';
import { canMoveEvent, complaintDeadlines, EVENT_TYPES, eventDeadlines, netPromoterScore, SATISFACTION_ITEMS, SEVERITIES, validateSurvey } from './safety-rules';

const QUALITY: RoleSlug[] = [RoleSlug.MEDICAL_DIRECTOR, RoleSlug.ADMIN, RoleSlug.SUPER_ADMIN];
const NOT_STAFF: string[] = [RoleSlug.PATIENT, RoleSlug.DEV];
const COMPLAINT_DESK: RoleSlug[] = [...QUALITY, RoleSlug.RECEPTIONIST, RoleSlug.NURSE, RoleSlug.MIDWIFE, RoleSlug.CASHIER];
const CHANNELS = ['ORALE', 'ECRITE', 'TELEPHONE', 'BOITE_A_SUGGESTIONS', 'RESEAUX_SOCIAUX', 'AUTRE'];
const CATEGORIES = ['ACCUEIL', 'ATTENTE', 'SOINS', 'COMMUNICATION', 'FACTURATION', 'HYGIENE', 'COMPORTEMENT_PERSONNEL', 'REPAS', 'PERTE_OBJET', 'AUTRE'];
const text = (value: unknown, max = 4000) => (typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null);

/**
 * Patient safety and experience: adverse events (declared by anyone, possibly
 * anonymously, analysed and closed by the quality team with tracked corrective
 * actions), complaints with deadlines, and satisfaction surveys with NPS.
 */
@Injectable()
export class PatientSafetyService {
  constructor(private readonly prisma: PrismaService, private readonly clinicContext: ClinicContextService) {}

  private async staff(input?: AuthenticatedActor) {
    const actor = await this.clinicContext.requireOperationalActor(input);
    if (NOT_STAFF.includes(actor.primaryRole)) throw new ForbiddenException('Réservé au personnel de l’établissement.');
    return actor;
  }
  private isQuality(actor: { primaryRole: string; roles: string[] }) {
    return QUALITY.some((role) => actor.primaryRole === role || actor.roles.includes(role));
  }
  private async quality(input?: AuthenticatedActor) {
    const actor = await this.staff(input);
    if (!this.isQuality(actor)) throw new ForbiddenException('Réservé à la direction et à la cellule qualité.');
    return actor;
  }
  private async nextNumber(model: 'adverseEvent' | 'patientComplaint', clinicId: string, prefix: string) {
    const year = new Date().getFullYear();
    const start = `${prefix}-${year}-`;
    const last = model === 'adverseEvent'
      ? await this.prisma.adverseEvent.findFirst({ where: { clinicId, number: { startsWith: start } }, orderBy: { number: 'desc' }, select: { number: true } })
      : await this.prisma.patientComplaint.findFirst({ where: { clinicId, number: { startsWith: start } }, orderBy: { number: 'desc' }, select: { number: true } });
    return (offset: number) => `${start}${String((last ? Number(last.number.slice(start.length)) : 0) + 1 + offset).padStart(5, '0')}`;
  }

  reference() {
    return { eventTypes: EVENT_TYPES, severities: SEVERITIES, channels: CHANNELS, categories: CATEGORIES, satisfactionItems: SATISFACTION_ITEMS };
  }

  // ---------- Adverse events ----------
  async declare(input: { type?: string; severity?: number; occurredAt?: string; location?: string; patientId?: string; description?: string; immediateActions?: string; anonymous?: boolean }, actorInput?: AuthenticatedActor, now = new Date()) {
    const actor = await this.staff(actorInput);
    if (!input.type || !(input.type in EVENT_TYPES)) throw new BadRequestException('Type d’événement inconnu.');
    const severity = Math.round(Number(input.severity));
    if (!(severity in SEVERITIES)) throw new BadRequestException('Gravité de 1 à 5.');
    const description = text(input.description);
    if (!description || description.length < 15) throw new BadRequestException('Décrivez les faits (au moins quelques phrases).');
    const occurredAt = input.occurredAt ? new Date(input.occurredAt) : now;
    if (Number.isNaN(occurredAt.getTime()) || occurredAt > now) throw new BadRequestException('Date de survenue invalide.');
    const patientId = text(input.patientId, 64);
    if (patientId && !(await this.prisma.patient.findFirst({ where: { id: patientId, clinicId: actor.clinicId }, select: { id: true } }))) throw new BadRequestException('Patient introuvable.');
    const deadlines = eventDeadlines(severity, now);
    const anonymous = Boolean(input.anonymous);
    const number = await this.nextNumber('adverseEvent', actor.clinicId, 'EI');
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        const row = await this.prisma.adverseEvent.create({ data: { clinicId: actor.clinicId, number: number(attempt), type: input.type, severity, occurredAt, location: text(input.location, 160), patientId, description, immediateActions: text(input.immediateActions), anonymous, reportedById: anonymous ? null : actor.id, directionNoticeBy: deadlines.directionNoticeBy, analysisBy: deadlines.analysisBy } });
        // An anonymous declaration stays anonymous in the audit trail too.
        await this.prisma.auditTrail.create({ data: { actorId: anonymous ? null : actor.id, entity: 'AdverseEvent', entityId: row.id, action: 'CREATE', after: { number: row.number, type: row.type, severity, anonymous } } });
        return { id: row.id, number: row.number, serious: deadlines.serious, analysisBy: row.analysisBy };
      } catch (error) {
        if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) throw error;
      }
    }
    throw new ConflictException('Numérotation simultanée : réessayez.');
  }

  /** The quality team sees every event; others see only what they declared under their name. */
  async events(query: { status?: string }, actorInput?: AuthenticatedActor, now = new Date()) {
    const actor = await this.staff(actorInput);
    const rows = await this.prisma.adverseEvent.findMany({
      where: { clinicId: actor.clinicId, ...(this.isQuality(actor) ? {} : { reportedById: actor.id }), ...(query.status ? { status: query.status } : {}) },
      orderBy: { reportedAt: 'desc' }, take: 300, include: { patient: { select: { id: true, firstName: true, lastName: true } }, actions: { orderBy: { dueAt: 'asc' } } },
    });
    return rows.map((row) => ({ ...row, analysisLate: row.status !== 'CLOS' && !row.analyzedAt && row.analysisBy < now, actionsLate: row.actions.filter((a) => a.status !== 'FAIT' && a.dueAt < now).length }));
  }

  async analyse(id: string, input: { rootCauses?: string; analysisMethod?: string }, actorInput?: AuthenticatedActor) {
    const actor = await this.quality(actorInput);
    const event = await this.prisma.adverseEvent.findFirst({ where: { id, clinicId: actor.clinicId } });
    if (!event) throw new NotFoundException('Événement introuvable.');
    if (!canMoveEvent(event.status, 'EN_ANALYSE') && event.status !== 'EN_ANALYSE') throw new ConflictException('Événement déjà clos.');
    const rootCauses = text(input.rootCauses);
    if (!rootCauses) throw new BadRequestException('Décrivez les causes identifiées.');
    const method = ['ALARM', 'ISHIKAWA', '5_POURQUOI', 'RMM', 'CREX'].includes(String(input.analysisMethod)) ? String(input.analysisMethod) : 'ALARM';
    return this.prisma.adverseEvent.update({ where: { id }, data: { status: 'EN_ANALYSE', rootCauses, analysisMethod: method, analyzedById: actor.id, analyzedAt: new Date() } });
  }

  async addAction(id: string, input: { description?: string; owner?: string; dueAt?: string }, actorInput?: AuthenticatedActor) {
    const actor = await this.quality(actorInput);
    const event = await this.prisma.adverseEvent.findFirst({ where: { id, clinicId: actor.clinicId } });
    if (!event) throw new NotFoundException('Événement introuvable.');
    if (event.status === 'CLOS') throw new ConflictException('Événement clos.');
    if (!event.analyzedAt) throw new BadRequestException('Analysez d’abord les causes avant de décider des actions.');
    const description = text(input.description, 1000); const owner = text(input.owner, 160);
    const dueAt = new Date(String(input.dueAt ?? ''));
    if (!description || !owner || Number.isNaN(dueAt.getTime())) throw new BadRequestException('Action, responsable et échéance requis.');
    return this.prisma.$transaction(async (tx) => {
      const action = await tx.correctiveAction.create({ data: { clinicId: actor.clinicId, eventId: id, description, owner, dueAt, createdById: actor.id } });
      if (event.status === 'EN_ANALYSE') await tx.adverseEvent.update({ where: { id }, data: { status: 'ACTIONS_EN_COURS' } });
      return action;
    });
  }

  async completeAction(actionId: string, evidence: string | undefined, actorInput?: AuthenticatedActor) {
    const actor = await this.quality(actorInput);
    const action = await this.prisma.correctiveAction.findFirst({ where: { id: actionId, clinicId: actor.clinicId } });
    if (!action) throw new NotFoundException('Action introuvable.');
    if (action.status === 'FAIT') throw new ConflictException('Action déjà réalisée.');
    const proof = text(evidence, 2000);
    if (!proof) throw new BadRequestException('Indiquez la preuve de réalisation (note de service, formation, achat…).');
    return this.prisma.correctiveAction.update({ where: { id: actionId }, data: { status: 'FAIT', doneAt: new Date(), doneById: actor.id, evidence: proof } });
  }

  async close(id: string, note: string | undefined, actorInput?: AuthenticatedActor) {
    const actor = await this.quality(actorInput);
    const event = await this.prisma.adverseEvent.findFirst({ where: { id, clinicId: actor.clinicId }, include: { actions: true } });
    if (!event) throw new NotFoundException('Événement introuvable.');
    if (!canMoveEvent(event.status, 'CLOS')) throw new ConflictException('Événement déjà clos.');
    if (event.severity >= 3 && !event.analyzedAt) throw new BadRequestException('Un événement de gravité 3 ou plus est analysé avant d’être clos.');
    if (event.actions.some((a) => a.status !== 'FAIT')) throw new BadRequestException('Des actions correctives ne sont pas encore réalisées.');
    const closingNote = text(note, 2000);
    if (!closingNote) throw new BadRequestException('Note de clôture requise.');
    return this.prisma.adverseEvent.update({ where: { id }, data: { status: 'CLOS', closedById: actor.id, closedAt: new Date(), closingNote } });
  }

  // ---------- Complaints ----------
  async receiveComplaint(input: { patientId?: string; complainantName?: string; complainantPhone?: string; relation?: string; channel?: string; category?: string; service?: string; description?: string }, actorInput?: AuthenticatedActor, now = new Date()) {
    const actor = await this.staff(actorInput);
    if (!COMPLAINT_DESK.some((role) => actor.primaryRole === role || actor.roles.includes(role))) throw new ForbiddenException('Plainte enregistrée par l’accueil, les soins ou la direction.');
    const name = text(input.complainantName, 160); const description = text(input.description);
    if (!name || !description) throw new BadRequestException('Nom du plaignant et objet de la plainte requis.');
    if (!CHANNELS.includes(String(input.channel)) || !CATEGORIES.includes(String(input.category))) throw new BadRequestException('Canal et catégorie requis.');
    const patientId = text(input.patientId, 64);
    if (patientId && !(await this.prisma.patient.findFirst({ where: { id: patientId, clinicId: actor.clinicId }, select: { id: true } }))) throw new BadRequestException('Patient introuvable.');
    const deadlines = complaintDeadlines(now);
    const number = await this.nextNumber('patientComplaint', actor.clinicId, 'PL');
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        return await this.prisma.patientComplaint.create({ data: { clinicId: actor.clinicId, number: number(attempt), patientId, complainantName: name, complainantPhone: text(input.complainantPhone, 30), relation: text(input.relation, 60), channel: String(input.channel), category: String(input.category), service: text(input.service, 120), description, receivedById: actor.id, receivedAt: now, ...deadlines } });
      } catch (error) {
        if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) throw error;
      }
    }
    throw new ConflictException('Numérotation simultanée : réessayez.');
  }

  async complaints(actorInput?: AuthenticatedActor, now = new Date()) {
    const actor = await this.staff(actorInput);
    const rows = await this.prisma.patientComplaint.findMany({ where: { clinicId: actor.clinicId, ...(this.isQuality(actor) ? {} : { receivedById: actor.id }) }, orderBy: { receivedAt: 'desc' }, take: 300, include: { patient: { select: { firstName: true, lastName: true } } } });
    return rows.map((row) => ({ ...row, late: row.status !== 'CLOTUREE' && ((!row.acknowledgedAt && row.acknowledgeBy < now) || (!row.respondedAt && row.answerBy < now)) }));
  }

  async acknowledgeComplaint(id: string, actorInput?: AuthenticatedActor) {
    const actor = await this.quality(actorInput);
    const row = await this.prisma.patientComplaint.findFirst({ where: { id, clinicId: actor.clinicId } });
    if (!row) throw new NotFoundException('Plainte introuvable.');
    if (row.acknowledgedAt) throw new ConflictException('Accusé de réception déjà fait.');
    return this.prisma.patientComplaint.update({ where: { id }, data: { acknowledgedAt: new Date(), status: 'EN_TRAITEMENT' } });
  }

  async answerComplaint(id: string, input: { response?: string; outcome?: string; createEvent?: boolean }, actorInput?: AuthenticatedActor) {
    const actor = await this.quality(actorInput);
    const row = await this.prisma.patientComplaint.findFirst({ where: { id, clinicId: actor.clinicId } });
    if (!row) throw new NotFoundException('Plainte introuvable.');
    if (row.status === 'CLOTUREE') throw new ConflictException('Plainte déjà clôturée.');
    const response = text(input.response);
    const outcome = ['FONDEE', 'PARTIELLEMENT_FONDEE', 'NON_FONDEE'].includes(String(input.outcome)) ? String(input.outcome) : null;
    if (!response || !outcome) throw new BadRequestException('Réponse apportée et conclusion (fondée, partiellement, non fondée) requises.');
    let linkedEventId: string | null = row.linkedEventId;
    if (input.createEvent && !linkedEventId && outcome !== 'NON_FONDEE') {
      const event = await this.declare({ type: 'AUTRE', severity: 2, occurredAt: row.receivedAt.toISOString(), patientId: row.patientId ?? undefined, description: `Issu de la plainte ${row.number} : ${row.description}` }, actorInput);
      linkedEventId = event.id;
    }
    return this.prisma.patientComplaint.update({ where: { id }, data: { response, outcome, respondedById: actor.id, respondedAt: new Date(), acknowledgedAt: row.acknowledgedAt ?? new Date(), status: 'CLOTUREE', linkedEventId } });
  }

  // ---------- Satisfaction ----------
  async survey(input: { patientId?: string; service?: string; context?: string; answers?: Record<string, unknown>; recommendation?: number; comment?: string }, actorInput?: AuthenticatedActor) {
    const actor = await this.staff(actorInput);
    let validated;
    try { validated = validateSurvey(input.answers ?? {}, input.recommendation); } catch (error) { throw new BadRequestException((error as Error).message); }
    const context = ['CONSULTATION', 'HOSPITALISATION', 'URGENCES', 'MATERNITE', 'EXAMENS', 'AUTRE'].includes(String(input.context)) ? String(input.context) : 'AUTRE';
    const patientId = text(input.patientId, 64);
    if (patientId && !(await this.prisma.patient.findFirst({ where: { id: patientId, clinicId: actor.clinicId }, select: { id: true } }))) throw new BadRequestException('Patient introuvable.');
    return this.prisma.satisfactionSurvey.create({ data: { clinicId: actor.clinicId, patientId, service: text(input.service, 120), context, answers: validated.items, recommendation: validated.recommendation, comment: text(input.comment, 2000), collectedById: actor.id } });
  }

  /** Dashboard of the quality committee over a period. */
  async dashboard(days: number, actorInput?: AuthenticatedActor, now = new Date()) {
    const actor = await this.quality(actorInput);
    const since = new Date(now.getTime() - Math.min(Math.max(days || 90, 7), 366) * 86_400_000);
    const [events, complaints, surveys] = await Promise.all([
      this.prisma.adverseEvent.findMany({ where: { clinicId: actor.clinicId, reportedAt: { gte: since } }, select: { type: true, severity: true, status: true, analysisBy: true, analyzedAt: true } }),
      this.prisma.patientComplaint.findMany({ where: { clinicId: actor.clinicId, receivedAt: { gte: since } }, select: { category: true, status: true, outcome: true, answerBy: true, respondedAt: true, receivedAt: true } }),
      this.prisma.satisfactionSurvey.findMany({ where: { clinicId: actor.clinicId, collectedAt: { gte: since } }, select: { answers: true, recommendation: true, context: true } }),
    ]);
    const count = <T,>(rows: T[], key: (row: T) => string) => rows.reduce<Record<string, number>>((acc, row) => { acc[key(row)] = (acc[key(row)] ?? 0) + 1; return acc; }, {});
    const averages: Record<string, number | null> = {};
    for (const item of Object.keys(SATISFACTION_ITEMS)) {
      const values = surveys.map((row) => (row.answers as Record<string, number>)[item]).filter((v) => typeof v === 'number');
      averages[item] = values.length ? Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10 : null;
    }
    const answered = complaints.filter((row) => row.respondedAt);
    return {
      since,
      events: { total: events.length, serious: events.filter((e) => e.severity >= 4).length, open: events.filter((e) => e.status !== 'CLOS').length, analysisLate: events.filter((e) => !e.analyzedAt && e.status !== 'CLOS' && e.analysisBy < now).length, byType: count(events, (e) => e.type), bySeverity: count(events, (e) => String(e.severity)) },
      complaints: { total: complaints.length, open: complaints.filter((c) => c.status !== 'CLOTUREE').length, answeredInTime: answered.filter((c) => c.respondedAt! <= c.answerBy).length, answered: answered.length, byCategory: count(complaints, (c) => c.category), founded: complaints.filter((c) => c.outcome === 'FONDEE' || c.outcome === 'PARTIELLEMENT_FONDEE').length },
      satisfaction: { responses: surveys.length, nps: netPromoterScore(surveys.map((s) => s.recommendation)), averages, byContext: count(surveys, (s) => s.context) },
    };
  }
}
