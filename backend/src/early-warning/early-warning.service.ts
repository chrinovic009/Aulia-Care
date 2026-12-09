import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { Prisma, RoleSlug } from '@prisma/client';
import { AuthenticatedActor, ClinicContextService } from '../core/clinic-context.service';
import { NotificationsService } from '../notifications/notifications.service';
import { OnCallService } from '../on-call/on-call.service';
import { PrismaService } from '../prisma/prisma.service';
import { computeNews2, isVitalSet, News2Result, news2Applicability, news2InputFromAct, PARAMETERS, RESPONSES, RISK_LABELS } from './news2';

const CLINICIANS: RoleSlug[] = [RoleSlug.PHYSICIAN, RoleSlug.SURGEON, RoleSlug.ANESTHESIOLOGIST, RoleSlug.MEDICAL_DIRECTOR, RoleSlug.MIDWIFE];
const READERS: RoleSlug[] = [...CLINICIANS, RoleSlug.NURSE, RoleSlug.ADMIN, RoleSlug.SUPER_ADMIN];
const OPEN_STAY = ['ADMITTED', 'TRANSFERRED'] as const;
const POSTPARTUM_DAYS = 42;
const patientBrief = { id: true, firstName: true, lastName: true, dateOfBirth: true, gender: true } as const;

export type ActVitals = { clinicId: string; patientId: string; actId: string; fieldKeys: readonly string[]; values: Record<string, unknown>; performedAt: Date; authorId: string };
export type EarlyWarningOutcome =
  | { computed: true; id: string; score: number | null; risk: string; riskLabel: string; response: string; missing: string[]; escalate: boolean; nextObservationDue: Date }
  | { computed: false; reason: string };

/**
 * NEWS2 early warning: computed from every nursing vital-signs set, escalated
 * to the stay physician (and the on-call physicians when the risk is high),
 * acknowledged by the physician with the response given. An escalation that
 * nobody could receive stays visible as "à prévenir" instead of disappearing.
 */
@Injectable()
export class EarlyWarningService {
  private readonly logger = new Logger(EarlyWarningService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly clinicContext: ClinicContextService,
    @Optional() private readonly notifications?: NotificationsService,
    @Optional() private readonly onCall?: OnCallService,
  ) {}

  private async reader(input?: AuthenticatedActor) {
    const actor = await this.clinicContext.requireOperationalActor(input);
    if (!READERS.some((role) => actor.primaryRole === role || actor.roles.includes(role))) throw new ForbiddenException('Score d’alerte précoce réservé aux soignants.');
    return actor;
  }

  private async pregnantOrPostpartum(client: Prisma.TransactionClient | PrismaService, clinicId: string, patientId: string, at: Date) {
    const since = new Date(at.getTime() - POSTPARTUM_DAYS * 86_400_000);
    const pregnancy = await client.pregnancy.findFirst({
      where: { clinicId, patientId, OR: [{ status: 'ONGOING' }, { status: 'DELIVERED', endedAt: { gte: since } }] },
      select: { id: true },
    });
    return Boolean(pregnancy);
  }

  /**
   * Scores a nursing act inside the caller's transaction. Returns null when
   * the act is not a vital-signs set; never throws for clinical values.
   */
  async scoreActInTx(tx: Prisma.TransactionClient, vitals: ActVitals): Promise<EarlyWarningOutcome | null> {
    if (!isVitalSet(vitals.fieldKeys)) return null;
    const patient = await tx.patient.findFirst({ where: { id: vitals.patientId, clinicId: vitals.clinicId }, select: { dateOfBirth: true } });
    if (!patient) return null;
    const applicability = news2Applicability({ dateOfBirth: patient.dateOfBirth, pregnant: await this.pregnantOrPostpartum(tx, vitals.clinicId, vitals.patientId, vitals.performedAt) }, vitals.performedAt);
    if (!applicability.applicable) return { computed: false, reason: applicability.reason ?? 'NEWS2 non applicable.' };
    const stay = await tx.hospitalization.findFirst({
      where: { clinicId: vitals.clinicId, patientId: vitals.patientId, status: { in: [...OPEN_STAY] }, deletedAt: null },
      orderBy: { admittedAt: 'desc' }, select: { id: true, spo2Scale2: true },
    });
    const result = computeNews2(news2InputFromAct(vitals.values), { scale2: Boolean(stay?.spo2Scale2) });
    const nextObservationDue = new Date(vitals.performedAt.getTime() + result.monitoringMinutes * 60_000);
    const row = await tx.earlyWarningScore.create({
      data: {
        clinicId: vitals.clinicId, patientId: vitals.patientId, hospitalizationId: stay?.id ?? null, nursingActId: vitals.actId,
        score: result.score, complete: result.complete, missing: result.missing,
        components: { ...result.components, partialScore: result.partialScore, scale: result.scale } as Prisma.InputJsonValue,
        risk: result.risk, redFlag: result.redFlag, observedAt: vitals.performedAt, nextObservationDue,
        escalation: result.escalate ? 'A_PREVENIR' : 'AUCUNE', recordedById: vitals.authorId,
      },
    });
    return { computed: true, id: row.id, score: result.score, risk: result.risk, riskLabel: RISK_LABELS[result.risk], response: result.response, missing: result.missing, escalate: result.escalate, nextObservationDue };
  }

  /** Sends an escalation after its score is committed; idempotent per score. */
  async escalate(scoreId: string, now = new Date()) {
    const row = await this.prisma.earlyWarningScore.findUnique({
      where: { id: scoreId },
      include: { patient: { select: patientBrief }, hospitalization: { select: { id: true, physicianId: true } } },
    });
    if (!row || row.escalation !== 'A_PREVENIR') return row;
    const recipients = new Set<string>();
    if (row.hospitalization?.physicianId) {
      const physician = await this.prisma.user.findFirst({ where: { id: row.hospitalization.physicianId, clinicId: row.clinicId, status: 'ACTIVE', deletedAt: null }, select: { id: true } });
      if (physician) recipients.add(physician.id);
    }
    // High risk, or nobody responsible for the patient: the on-call physicians are called.
    if (this.onCall && (row.risk === 'ELEVE' || recipients.size === 0)) {
      const onCall = await this.onCall.onCallUserIds(row.clinicId, now);
      for (const id of onCall.onSite.length ? onCall.onSite : onCall.all) recipients.add(id);
    }
    if (!recipients.size || !this.notifications) return row;
    const name = `${row.patient.lastName} ${row.patient.firstName}`.trim();
    const scoreText = row.score === null ? `score partiel ≥ ${(row.components as { partialScore?: number }).partialScore ?? '?'}` : `NEWS2 = ${row.score}`;
    const notified: string[] = [];
    for (const recipientId of recipients) {
      try {
        await this.notifications.createAndEmit({
          recipientId, patientId: row.patientId, type: 'ALERT', priority: row.risk === 'ELEVE' ? 'CRITICAL' : 'HIGH',
          title: `Alerte précoce : ${name} (${scoreText})`,
          message: `${RISK_LABELS[row.risk as keyof typeof RISK_LABELS] ?? row.risk}. ${RESPONSES[row.risk as keyof typeof RESPONSES] ?? ''}`.trim(),
          relatedEntity: 'early-warning', relatedId: row.id,
        });
        notified.push(recipientId);
      } catch (error) {
        this.logger.warn(`Alerte précoce non délivrée à ${recipientId} : ${(error as Error).message}`);
      }
    }
    if (!notified.length) return row;
    return this.prisma.earlyWarningScore.updateMany({ where: { id: row.id, escalation: 'A_PREVENIR' }, data: { escalation: 'PREVENU', notifiedUserIds: notified, notifiedAt: now } });
  }

  /** The physician records that the alert was seen and what was done. */
  async acknowledge(id: string, response: string | undefined, actorInput?: AuthenticatedActor, now = new Date()) {
    const actor = await this.reader(actorInput);
    if (!CLINICIANS.some((role) => actor.primaryRole === role || actor.roles.includes(role))) throw new ForbiddenException('La prise en charge d’une alerte est attestée par un médecin ou une sage-femme.');
    const text = response?.trim();
    if (!text || text.length < 5) throw new BadRequestException('Décrivez la conduite tenue (examen, traitement, transfert…).');
    const updated = await this.prisma.earlyWarningScore.updateMany({
      where: { id, clinicId: actor.clinicId, escalation: { in: ['A_PREVENIR', 'PREVENU'] } },
      data: { escalation: 'PRIS_EN_CHARGE', acknowledgedById: actor.id, acknowledgedAt: now, response: text.slice(0, 2000) },
    });
    if (updated.count !== 1) {
      const exists = await this.prisma.earlyWarningScore.findFirst({ where: { id, clinicId: actor.clinicId }, select: { escalation: true } });
      if (!exists) throw new NotFoundException('Alerte introuvable.');
      throw new ConflictException('Cette alerte n’attend pas de prise en charge.');
    }
    await this.prisma.auditTrail.create({ data: { actorId: actor.id, entity: 'EarlyWarningScore', entityId: id, action: 'UPDATE', after: { escalation: 'PRIS_EN_CHARGE' } } });
    return { acknowledged: true };
  }

  /** Every open stay with its latest score, overdue observations and unanswered alerts first. */
  async board(actorInput?: AuthenticatedActor, now = new Date()) {
    const actor = await this.reader(actorInput);
    const stays = await this.prisma.hospitalization.findMany({
      where: { clinicId: actor.clinicId, status: { in: [...OPEN_STAY] }, deletedAt: null },
      select: { id: true, admittedAt: true, bedNumber: true, spo2Scale2: true, physicianId: true, patient: { select: patientBrief }, ServiceUnit: { select: { name: true } } },
      take: 500,
    });
    const latest = stays.length ? await this.prisma.earlyWarningScore.findMany({
      where: { clinicId: actor.clinicId, hospitalizationId: { in: stays.map((stay) => stay.id) } },
      orderBy: { observedAt: 'desc' }, distinct: ['hospitalizationId'],
    }) : [];
    const byStay = new Map(latest.map((row) => [row.hospitalizationId, row]));
    const rows = stays.map((stay) => {
      const last = byStay.get(stay.id) ?? null;
      const overdue = last?.nextObservationDue ? last.nextObservationDue < now : now.getTime() - stay.admittedAt.getTime() > 4 * 3_600_000;
      return {
        stayId: stay.id, patient: stay.patient, unit: stay.ServiceUnit?.name ?? null, bed: stay.bedNumber, scale2: stay.spo2Scale2, mine: stay.physicianId === actor.id,
        latest: last && { id: last.id, score: last.score, risk: last.risk, riskLabel: RISK_LABELS[last.risk as keyof typeof RISK_LABELS] ?? last.risk, missing: last.missing, observedAt: last.observedAt, nextObservationDue: last.nextObservationDue, escalation: last.escalation, components: last.components },
        overdue,
      };
    });
    const weight = (row: (typeof rows)[number]) => (row.latest?.escalation === 'A_PREVENIR' ? 0 : row.latest?.escalation === 'PREVENU' ? 1 : row.latest?.risk === 'ELEVE' ? 2 : row.overdue ? 3 : row.latest?.risk === 'MOYEN' ? 4 : 5);
    return rows.sort((a, b) => weight(a) - weight(b) || (b.latest?.score ?? -1) - (a.latest?.score ?? -1));
  }

  async history(patientId: string, actorInput?: AuthenticatedActor) {
    const actor = await this.reader(actorInput);
    return this.prisma.earlyWarningScore.findMany({ where: { clinicId: actor.clinicId, patientId }, orderBy: { observedAt: 'desc' }, take: 60 });
  }

  /** The physician prescribes SpO2 scale 2 (hypercapnic respiratory failure) for a stay, or withdraws it. */
  async setScale2(stayId: string, enabled: boolean, actorInput?: AuthenticatedActor) {
    const actor = await this.reader(actorInput);
    if (![RoleSlug.PHYSICIAN, RoleSlug.SURGEON, RoleSlug.ANESTHESIOLOGIST].some((role) => actor.primaryRole === role)) throw new ForbiddenException('L’échelle SpO₂ 2 est une prescription médicale.');
    const stay = await this.prisma.hospitalization.findFirst({ where: { id: stayId, clinicId: actor.clinicId, status: { in: [...OPEN_STAY] } }, select: { id: true, patientId: true, spo2Scale2: true } });
    if (!stay) throw new NotFoundException('Hospitalisation en cours introuvable.');
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${`patient-workflow:${actor.clinicId}:${stay.patientId}`}))`);
      await tx.hospitalization.update({ where: { id: stay.id }, data: { spo2Scale2: enabled, spo2Scale2ById: actor.id, spo2Scale2At: new Date(), version: { increment: 1 } } });
      await tx.auditTrail.create({ data: { actorId: actor.id, entity: 'HOSPITALIZATION', entityId: stay.id, action: 'UPDATE', before: { spo2Scale2: stay.spo2Scale2 }, after: { spo2Scale2: enabled } } });
    });
    return { stayId, spo2Scale2: enabled };
  }

  reference() {
    return { parameters: PARAMETERS, risks: RISK_LABELS, responses: RESPONSES };
  }

  /** Exposed for previews in forms: the score these values would give. */
  preview(values: Record<string, unknown>, scale2 = false): News2Result {
    return computeNews2(news2InputFromAct(values), { scale2 });
  }
}
