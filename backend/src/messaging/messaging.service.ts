import { BadRequestException, ForbiddenException, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma, RoleSlug } from '@prisma/client';
import { AuthenticatedActor, ClinicContextService } from '../core/clinic-context.service';
import { PrismaService } from '../prisma/prisma.service';
import { DEFAULT_REMINDER, normalisePhone, render, retryDelayMs } from './messaging-rules';

const MANAGERS: RoleSlug[] = [RoleSlug.ADMIN, RoleSlug.SUPER_ADMIN];
type Sender = (message: { channel: string; to: string; body: string; sender: string | null }) => Promise<{ providerId?: string }>;

/**
 * SMS / WhatsApp: appointment reminders and a test message, through an
 * outbox (one reminder per appointment, retried twice, every attempt
 * traced). The provider is reached with a generic HTTP gateway configured
 * in the server environment (MESSAGING_GATEWAY_URL, MESSAGING_GATEWAY_TOKEN);
 * without it, messages are kept and marked "not sent" instead of being lost.
 */
@Injectable()
export class MessagingService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MessagingService.name);
  private timer: NodeJS.Timeout | null = null;
  sender: Sender = (message) => this.httpGateway(message);

  constructor(private readonly prisma: PrismaService, private readonly clinicContext: ClinicContextService) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test' || process.env.MESSAGING_WORKER === 'off') return;
    const run = () => { void this.tick().catch((error) => this.logger.warn(`Messagerie : ${(error as Error).message}`)); };
    setTimeout(run, 120_000).unref?.();
    this.timer = setInterval(run, 5 * 60_000);
    this.timer.unref?.();
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  private async httpGateway(message: { channel: string; to: string; body: string; sender: string | null }) {
    const url = process.env.MESSAGING_GATEWAY_URL;
    if (!url) throw new Error('Passerelle SMS/WhatsApp non configurée sur le serveur.');
    const response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...(process.env.MESSAGING_GATEWAY_TOKEN ? { authorization: `Bearer ${process.env.MESSAGING_GATEWAY_TOKEN}` } : {}) }, body: JSON.stringify({ channel: message.channel, to: message.to, text: message.body, sender: message.sender }), signal: AbortSignal.timeout(15_000) });
    if (!response.ok) throw new Error(`Passerelle : HTTP ${response.status}`);
    const payload = (await response.json().catch(() => ({}))) as { id?: string; messageId?: string };
    return { providerId: payload.id ?? payload.messageId };
  }

  private async manager(input?: AuthenticatedActor) {
    const actor = await this.clinicContext.requireOperationalActor(input);
    if (!MANAGERS.some((role) => actor.primaryRole === role || actor.roles.includes(role))) throw new ForbiddenException('Réservé à l’administration.');
    return actor;
  }

  async settings(actorInput?: AuthenticatedActor) {
    const actor = await this.manager(actorInput);
    const row = await this.prisma.messagingSetting.findUnique({ where: { clinicId: actor.clinicId } });
    const since = new Date(Date.now() - 30 * 86_400_000);
    const counts = await this.prisma.outboundMessage.groupBy({ by: ['status'], where: { clinicId: actor.clinicId, createdAt: { gte: since } }, _count: { _all: true } });
    return {
      enabled: row?.enabled ?? false, channel: row?.channel ?? 'SMS', reminderHoursBefore: row?.reminderHoursBefore ?? 24, senderName: row?.senderName ?? null, reminderTemplate: row?.reminderTemplate ?? DEFAULT_REMINDER,
      gatewayConfigured: Boolean(process.env.MESSAGING_GATEWAY_URL), last30Days: Object.fromEntries(counts.map((row) => [row.status, row._count._all])),
    };
  }

  async saveSettings(input: { enabled?: boolean; channel?: string; reminderHoursBefore?: number; senderName?: string; reminderTemplate?: string }, actorInput?: AuthenticatedActor) {
    const actor = await this.manager(actorInput);
    const hours = Math.round(Number(input.reminderHoursBefore ?? 24));
    if (!Number.isFinite(hours) || hours < 1 || hours > 168) throw new BadRequestException('Rappel entre 1 et 168 heures avant.');
    const channel = input.channel === 'WHATSAPP' ? 'WHATSAPP' : 'SMS';
    const template = typeof input.reminderTemplate === 'string' && input.reminderTemplate.trim() ? input.reminderTemplate.trim().slice(0, 500) : null;
    if (template && !template.includes('{date}')) throw new BadRequestException('Le message doit contenir {date}.');
    const data = { enabled: Boolean(input.enabled), channel, reminderHoursBefore: hours, senderName: typeof input.senderName === 'string' ? input.senderName.trim().slice(0, 11) || null : null, reminderTemplate: template, updatedById: actor.id };
    await this.prisma.messagingSetting.upsert({ where: { clinicId: actor.clinicId }, create: { clinicId: actor.clinicId, ...data }, update: data });
    return this.settings(actorInput);
  }

  async testMessage(to: string | undefined, actorInput?: AuthenticatedActor) {
    const actor = await this.manager(actorInput);
    const phone = normalisePhone(to);
    if (!phone) throw new BadRequestException('Numéro invalide.');
    const setting = await this.prisma.messagingSetting.findUnique({ where: { clinicId: actor.clinicId } });
    const row = await this.prisma.outboundMessage.create({ data: { clinicId: actor.clinicId, channel: setting?.channel ?? 'SMS', to: phone, body: 'Message de test Aulia Care : la messagerie de votre établissement fonctionne.', purpose: 'TEST', createdById: actor.id } });
    await this.deliver(row.id);
    return this.prisma.outboundMessage.findUnique({ where: { id: row.id } });
  }

  async outbox(actorInput?: AuthenticatedActor) {
    const actor = await this.manager(actorInput);
    return this.prisma.outboundMessage.findMany({ where: { clinicId: actor.clinicId }, orderBy: { createdAt: 'desc' }, take: 200, select: { id: true, channel: true, to: true, body: true, purpose: true, status: true, attempts: true, lastError: true, createdAt: true, sentAt: true, patient: { select: { firstName: true, lastName: true } } } });
  }

  /** Queues the reminders due now for every establishment that enabled them (idempotent: one per appointment). */
  async queueReminders(now = new Date()) {
    const settings = await this.prisma.messagingSetting.findMany({ where: { enabled: true }, include: { clinic: { select: { name: true, timezone: true } } } });
    let queued = 0;
    for (const setting of settings) {
      const until = new Date(now.getTime() + setting.reminderHoursBefore * 3_600_000);
      const appointments = await this.prisma.appointment.findMany({ where: { clinicId: setting.clinicId, deletedAt: null, status: { in: ['SCHEDULED', 'CONFIRMED'] }, scheduledAt: { gt: now, lte: until } }, select: { id: true, scheduledAt: true, patient: { select: { id: true, firstName: true, phone: true, messagingOptOut: true } } } });
      for (const appointment of appointments) {
        const phone = normalisePhone(appointment.patient.phone);
        if (!phone || appointment.patient.messagingOptOut) continue;
        const zone = setting.clinic.timezone || 'Africa/Lubumbashi';
        const body = render(setting.reminderTemplate || DEFAULT_REMINDER, {
          prenom: appointment.patient.firstName, etablissement: setting.clinic.name,
          date: appointment.scheduledAt.toLocaleDateString('fr-FR', { timeZone: zone }), heure: appointment.scheduledAt.toLocaleTimeString('fr-FR', { timeZone: zone, hour: '2-digit', minute: '2-digit' }),
        });
        try {
          await this.prisma.outboundMessage.create({ data: { clinicId: setting.clinicId, patientId: appointment.patient.id, channel: setting.channel, to: phone, body, purpose: 'RAPPEL_RDV', dedupeKey: `RDV-${appointment.id}`, sendAfter: now } });
          queued += 1;
        } catch (error) {
          if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) throw error;
        }
      }
    }
    return queued;
  }

  private async deliver(id: string) {
    const message = await this.prisma.outboundMessage.findUnique({ where: { id }, include: { clinic: { select: { messagingSetting: { select: { senderName: true } } } } } });
    if (!message || message.status === 'SENT') return;
    const attempts = message.attempts + 1;
    try {
      const result = await this.sender({ channel: message.channel, to: message.to, body: message.body, sender: message.clinic.messagingSetting?.senderName ?? null });
      await this.prisma.outboundMessage.update({ where: { id }, data: { status: 'SENT', attempts, sentAt: new Date(), providerId: result.providerId ?? null, lastError: null } });
    } catch (error) {
      const delay = retryDelayMs(attempts);
      await this.prisma.outboundMessage.update({ where: { id }, data: { status: delay === null ? 'FAILED' : 'QUEUED', attempts, lastError: (error as Error).message.slice(0, 500), sendAfter: new Date(Date.now() + (delay ?? 0)) } });
    }
  }

  /** One worker cycle: queue the reminders, then send what is due. */
  async tick(now = new Date()) {
    const queued = await this.queueReminders(now);
    // Due as of the end of queueing: the reminders just queued are sent in the same cycle.
    const due = await this.prisma.outboundMessage.findMany({ where: { status: 'QUEUED', sendAfter: { lte: new Date(Math.max(now.getTime(), Date.now())) } }, orderBy: { createdAt: 'asc' }, take: 100, select: { id: true } });
    for (const row of due) await this.deliver(row.id);
    return { queued, attempted: due.length };
  }
}
