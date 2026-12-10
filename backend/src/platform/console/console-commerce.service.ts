import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomBytes } from 'node:crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { validateModules } from '../modules/care-modules.catalog';
import { ConsoleAccessService, requireText, toNumber } from './console-access.service';
import { addMonths, DAY_MS, effectiveLicenceStatus, invoiceStatus, round2, suspensionDue } from './console-rules';

const LAYERS = ['CORE', 'DIAGNOSTIC', 'CONNECTED'];
const PAYMENT_METHODS = ['CASH', 'BANK_TRANSFER', 'MOBILE_MONEY', 'CARD', 'CHEQUE', 'OTHER'];

type PlanInput = { code?: string; kind?: string; name?: string; description?: string; price?: number | string; currency?: string; periodMonths?: number | string; trialDays?: number | string; graceDays?: number | string; layers?: string[]; modules?: string[]; active?: boolean };

const positiveAmount = (value: unknown, label: string) => {
  const amount = round2(Number(value));
  if (!Number.isFinite(amount) || amount <= 0) throw new BadRequestException(`${label} doit être un montant positif.`);
  return amount;
};
const boundedInt = (value: unknown, fallback: number, min: number, max: number) => {
  const parsed = Number.parseInt(String(value ?? fallback), 10);
  return Number.isFinite(parsed) ? Math.max(min, Math.min(max, parsed)) : fallback;
};

/**
 * Offers, licences (usage rights) and platform invoicing (financial obligations).
 * The two are kept separate: an unpaid invoice never silently changes a licence.
 */
@Injectable()
export class ConsoleCommerceService {
  constructor(private readonly prisma: PrismaService, private readonly access: ConsoleAccessService) {}

  // ─── Offers and add-ons ─────────────────────────────────────────────
  async plans(actorId: string | undefined) {
    await this.access.requireDev(actorId);
    const plans = await this.prisma.platformPlan.findMany({ orderBy: [{ kind: 'asc' }, { price: 'asc' }], include: { _count: { select: { licences: true } } } });
    return Promise.all(plans.map(async (plan) => ({
      ...plan,
      addonLicenceCount: plan.kind === 'ADDON' ? await this.prisma.platformLicence.count({ where: { addons: { has: plan.code } } }) : 0,
    })));
  }

  private planData(dto: PlanInput) {
    const layers = [...new Set((dto.layers ?? []).filter((layer) => LAYERS.includes(layer)))];
    let modules: string[] = [];
    try { modules = dto.modules?.length ? validateModules(dto.modules) : []; } catch (error) { throw new BadRequestException((error as Error).message); }
    if ((dto.kind ?? 'PLAN') === 'PLAN' && !layers.includes('CORE')) throw new BadRequestException('Une offre inclut toujours Aulia Care Core.');
    return {
      kind: dto.kind === 'ADDON' ? 'ADDON' : 'PLAN',
      name: requireText(dto.name, 'Le nom de l’offre', 120),
      description: dto.description?.trim() || null,
      price: positiveAmount(dto.price, 'Le prix'),
      currency: (dto.currency || 'USD').trim().toUpperCase().slice(0, 3),
      periodMonths: boundedInt(dto.periodMonths, 12, 1, 60),
      trialDays: boundedInt(dto.trialDays, 0, 0, 180),
      graceDays: boundedInt(dto.graceDays, 15, 0, 120),
      layers,
      modules,
      active: dto.active !== false,
    };
  }

  async savePlan(actorId: string | undefined, dto: PlanInput, planId?: string) {
    const actor = await this.access.requireDev(actorId);
    const data = this.planData(dto);
    return this.prisma.$transaction(async (tx) => {
      let plan;
      if (planId) {
        const current = await tx.platformPlan.findUnique({ where: { id: planId }, include: { _count: { select: { licences: true } } } });
        if (!current) throw new NotFoundException('Offre ou option introuvable.');
        const addonLicenceCount = current.kind === 'ADDON' ? await tx.platformLicence.count({ where: { addons: { has: current.code } } }) : 0;
        if (current.kind !== data.kind && (current._count.licences > 0 || addonLicenceCount > 0)) {
          throw new BadRequestException('Le type de cette offre ne peut pas changer tant qu’elle est rattachée à des licences.');
        }
        plan = await tx.platformPlan.update({ where: { id: planId }, data });
      } else {
        plan = await tx.platformPlan.create({ data: { ...data, code: requireText(dto.code, 'Le code', 40).toUpperCase().replace(/[^A-Z0-9_-]/g, '_') } });
      }
      await this.access.audit(tx, { actorId: actor.id, action: 'PLAN_CHANGED', target: plan.id, summary: `${planId ? 'Offre modifiée' : 'Offre créée'} : ${plan.name} (${toNumber(plan.price)} ${plan.currency})`, metadata: { layers: plan.layers, modules: plan.modules } });
      return plan;
    });
  }

  async deletePlan(actorId: string | undefined, planId: string) {
    const actor = await this.access.requireDev(actorId);
    return this.prisma.$transaction(async (tx) => {
      const plan = await tx.platformPlan.findUnique({ where: { id: planId }, include: { _count: { select: { licences: true } } } });
      if (!plan) throw new NotFoundException('Offre ou option introuvable.');
      const addonLicenceCount = plan.kind === 'ADDON' ? await tx.platformLicence.count({ where: { addons: { has: plan.code } } }) : 0;
      if (plan._count.licences > 0 || addonLicenceCount > 0) {
        throw new BadRequestException('Suppression impossible : cette offre ou option est utilisée par une ou plusieurs licences. Suspendez-la pour empêcher de nouvelles attributions.');
      }
      await tx.platformPlan.delete({ where: { id: planId } });
      await this.access.audit(tx, { actorId: actor.id, action: 'PLAN_DELETED', target: plan.id, summary: `${plan.kind === 'ADDON' ? 'Option' : 'Offre'} supprimée : ${plan.name} (${plan.code})` });
      return { id: plan.id, deleted: true };
    });
  }

  // ─── Licences ───────────────────────────────────────────────────────
  async licences(actorId: string | undefined) {
    await this.access.requireDev(actorId);
    const now = new Date();
    const [licences, layers] = await Promise.all([
      this.prisma.platformLicence.findMany({ include: { plan: true, clinic: { select: { id: true, name: true, status: true } } }, orderBy: { endsAt: 'asc' } }),
      this.prisma.platformLayerConfiguration.findMany({ select: { clinicId: true, enabledLayers: true } }),
    ]);
    const layersOf = new Map(layers.map((row) => [row.clinicId, row.enabledLayers.map(String)]));
    return licences.map((licence) => {
      const enabled = layersOf.get(licence.clinicId) ?? [];
      return {
        ...licence,
        price: toNumber(licence.plan.price),
        effectiveStatus: effectiveLicenceStatus(licence, now),
        daysLeft: Math.ceil((licence.endsAt.getTime() - now.getTime()) / DAY_MS),
        // Rights actually enabled beyond what the licence grants (to regularise).
        layersOutsideLicence: enabled.filter((layer) => !licence.plan.layers.includes(layer)),
      };
    });
  }

  private invoiceNumber(now: Date) {
    return `AUL-${now.getUTCFullYear()}-${now.getTime().toString(36).toUpperCase()}${randomBytes(2).toString('hex').toUpperCase()}`;
  }

  private async addonPlans(codes: string[] | undefined) {
    if (!codes?.length) return [];
    const addons = await this.prisma.platformPlan.findMany({ where: { code: { in: codes }, kind: 'ADDON', active: true } });
    if (addons.length !== new Set(codes).size) throw new BadRequestException('Option inconnue ou inactive.');
    return addons;
  }

  /** Grants a licence; an earlier active licence of the establishment is replaced. Issues its first invoice unless it is a trial. */
  async assignLicence(actorId: string | undefined, dto: { clinicId?: string; planId?: string; trial?: boolean; addons?: string[]; autoRenew?: boolean; startsAt?: string }) {
    const actor = await this.access.requireDev(actorId);
    const clinic = await this.access.requireClinic(requireText(dto.clinicId, 'L’établissement'));
    const plan = await this.prisma.platformPlan.findFirst({ where: { id: requireText(dto.planId, 'L’offre'), kind: 'PLAN', active: true } });
    if (!plan) throw new NotFoundException('Offre introuvable ou inactive.');
    const addons = await this.addonPlans(dto.addons);
    const now = new Date();
    const startsAt = dto.startsAt ? new Date(dto.startsAt) : now;
    if (Number.isNaN(startsAt.getTime())) throw new BadRequestException('Date de début invalide.');
    const trial = Boolean(dto.trial) && plan.trialDays > 0;
    const trialEndsAt = trial ? new Date(startsAt.getTime() + plan.trialDays * DAY_MS) : null;
    const endsAt = trial ? trialEndsAt! : addMonths(startsAt, plan.periodMonths);
    return this.prisma.$transaction(async (tx) => {
      await tx.platformLicence.updateMany({ where: { clinicId: clinic.id, status: { in: ['ACTIVE', 'TRIAL'] } }, data: { status: 'CANCELLED' } });
      const licence = await tx.platformLicence.create({ data: { clinicId: clinic.id, planId: plan.id, status: trial ? 'TRIAL' : 'ACTIVE', startsAt, endsAt, trialEndsAt, autoRenew: dto.autoRenew !== false, addons: addons.map((addon) => addon.code), createdById: actor.id } });
      await this.access.audit(tx, { actorId: actor.id, action: 'LICENCE_ACTIVATED', clinicId: clinic.id, target: licence.id, summary: `${clinic.name} : licence ${plan.name}${trial ? ` (essai ${plan.trialDays} j)` : ''}${addons.length ? ` + ${addons.map((addon) => addon.name).join(', ')}` : ''}` });
      if (!trial) await this.issueForLicence(tx, actor.id, clinic.id, licence.id, plan, addons, now);
      return licence;
    });
  }

  private async issueForLicence(tx: Prisma.TransactionClient, actorId: string, clinicId: string, licenceId: string, plan: { name: string; price: Prisma.Decimal; currency: string; periodMonths: number }, addons: Array<{ name: string; price: Prisma.Decimal }>, now: Date) {
    const amount = round2(toNumber(plan.price) + addons.reduce((sum, addon) => sum + toNumber(addon.price), 0));
    const invoice = await tx.platformInvoice.create({ data: { clinicId, licenceId, number: this.invoiceNumber(now), label: `Licence ${plan.name} — ${plan.periodMonths} mois${addons.length ? ` + ${addons.map((addon) => addon.name).join(', ')}` : ''}`, amount, currency: plan.currency, issuedAt: now, dueAt: new Date(now.getTime() + 30 * DAY_MS), createdById: actorId } });
    await this.access.audit(tx, { actorId, action: 'INVOICE_ISSUED', clinicId, target: invoice.id, summary: `Facture ${invoice.number} : ${amount} ${plan.currency}` });
    return invoice;
  }

  async renewLicence(actorId: string | undefined, licenceId: string) {
    const actor = await this.access.requireDev(actorId);
    const licence = await this.prisma.platformLicence.findUnique({ where: { id: licenceId }, include: { plan: true } });
    if (!licence || licence.status === 'CANCELLED') throw new NotFoundException('Licence introuvable ou annulée.');
    const addons = await this.addonPlans(licence.addons);
    const now = new Date();
    const base = licence.endsAt.getTime() > now.getTime() ? licence.endsAt : now;
    return this.prisma.$transaction(async (tx) => {
      const renewed = await tx.platformLicence.update({ where: { id: licence.id }, data: { status: 'ACTIVE', trialEndsAt: null, endsAt: addMonths(base, licence.plan.periodMonths), suspendedAt: null, suspendedReason: null } });
      await this.access.audit(tx, { actorId: actor.id, action: 'LICENCE_RENEWED', clinicId: licence.clinicId, target: licence.id, summary: `Licence ${licence.plan.name} renouvelée jusqu’au ${renewed.endsAt.toISOString().slice(0, 10)}` });
      await this.issueForLicence(tx, actor.id, licence.clinicId, licence.id, licence.plan, addons, now);
      return renewed;
    });
  }

  /**
   * Suspends or restores a licence. Suspension records the contractual
   * decision; cutting software access stays a separate, explicit action
   * (Établissements tab) so care is never stopped silently.
   */
  async setLicenceStatus(actorId: string | undefined, licenceId: string, dto: { status?: string; reason?: string }) {
    const actor = await this.access.requireDev(actorId);
    const licence = await this.prisma.platformLicence.findUnique({ where: { id: licenceId }, include: { plan: { select: { name: true } } } });
    if (!licence) throw new NotFoundException('Licence introuvable.');
    const status = dto.status === 'ACTIVE' ? 'ACTIVE' : dto.status === 'CANCELLED' ? 'CANCELLED' : 'SUSPENDED';
    const reason = status === 'ACTIVE' ? dto.reason?.trim() || 'Rétablie' : requireText(dto.reason, 'Le motif');
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.platformLicence.update({ where: { id: licence.id }, data: { status, suspendedAt: status === 'SUSPENDED' ? new Date() : null, suspendedReason: status === 'SUSPENDED' ? reason : null, ...(status === 'CANCELLED' ? { autoRenew: false } : {}) } });
      await this.access.audit(tx, { actorId: actor.id, action: status === 'ACTIVE' ? 'LICENCE_REACTIVATED' : status === 'CANCELLED' ? 'LICENCE_CANCELLED' : 'LICENCE_SUSPENDED', clinicId: licence.clinicId, target: licence.id, summary: `Licence ${licence.plan.name} : ${status} — ${reason}` });
      return updated;
    });
  }

  // ─── Invoices and payments ──────────────────────────────────────────
  private paidOf(payments: Array<{ amount: Prisma.Decimal; kind: string }>) {
    return round2(payments.reduce((sum, payment) => sum + (payment.kind === 'REFUND' ? -1 : 1) * toNumber(payment.amount), 0));
  }

  async invoices(actorId: string | undefined) {
    await this.access.requireDev(actorId);
    const now = new Date();
    const invoices = await this.prisma.platformInvoice.findMany({ include: { payments: { orderBy: { receivedAt: 'desc' } }, clinic: { select: { id: true, name: true } } }, orderBy: { issuedAt: 'desc' }, take: 500 });
    return invoices.map((invoice) => {
      const paid = this.paidOf(invoice.payments);
      const amount = toNumber(invoice.amount);
      return { ...invoice, amount, paid, remaining: round2(Math.max(0, amount - paid)), status: invoiceStatus({ amount, dueAt: invoice.dueAt, status: invoice.status }, paid, now), payments: invoice.payments.map((payment) => ({ ...payment, amount: toNumber(payment.amount) })) };
    });
  }

  async createInvoice(actorId: string | undefined, dto: { clinicId?: string; label?: string; amount?: number | string; currency?: string; dueInDays?: number | string; licenceId?: string }) {
    const actor = await this.access.requireDev(actorId);
    const clinic = await this.access.requireClinic(requireText(dto.clinicId, 'L’établissement'));
    const now = new Date();
    const amount = positiveAmount(dto.amount, 'Le montant');
    return this.prisma.$transaction(async (tx) => {
      const invoice = await tx.platformInvoice.create({ data: { clinicId: clinic.id, licenceId: dto.licenceId || null, number: this.invoiceNumber(now), label: requireText(dto.label, 'Le libellé', 200), amount, currency: (dto.currency || 'USD').toUpperCase().slice(0, 3), issuedAt: now, dueAt: new Date(now.getTime() + boundedInt(dto.dueInDays, 30, 0, 365) * DAY_MS), createdById: actor.id } });
      await this.access.audit(tx, { actorId: actor.id, action: 'INVOICE_ISSUED', clinicId: clinic.id, target: invoice.id, summary: `Facture ${invoice.number} : ${amount} ${invoice.currency}` });
      return invoice;
    });
  }

  async cancelInvoice(actorId: string | undefined, invoiceId: string, reason?: string) {
    const actor = await this.access.requireDev(actorId);
    const invoice = await this.prisma.platformInvoice.findUnique({ where: { id: invoiceId }, include: { payments: true } });
    if (!invoice) throw new NotFoundException('Facture introuvable.');
    if (this.paidOf(invoice.payments) > 0) throw new BadRequestException('Une facture déjà payée ne s’annule pas : enregistrez un remboursement.');
    const why = requireText(reason, 'Le motif');
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.platformInvoice.update({ where: { id: invoice.id }, data: { status: 'CANCELLED' } });
      await this.access.audit(tx, { actorId: actor.id, action: 'INVOICE_CANCELLED', clinicId: invoice.clinicId, target: invoice.id, summary: `Facture ${invoice.number} annulée — ${why}` });
      return updated;
    });
  }

  async recordPayment(actorId: string | undefined, invoiceId: string, dto: { kind?: string; amount?: number | string; method?: string; reference?: string; receivedAt?: string }) {
    const actor = await this.access.requireDev(actorId);
    const kind = dto.kind === 'REFUND' ? 'REFUND' : 'PAYMENT';
    const amount = positiveAmount(dto.amount, 'Le montant');
    const method = PAYMENT_METHODS.includes(String(dto.method)) ? String(dto.method) : 'OTHER';
    const receivedAt = dto.receivedAt ? new Date(dto.receivedAt) : new Date();
    if (Number.isNaN(receivedAt.getTime()) || receivedAt.getTime() > Date.now() + 60_000) throw new BadRequestException('Date de réception invalide.');
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`platform-invoice:${invoiceId}`}))`;
      const invoice = await tx.platformInvoice.findUnique({ where: { id: invoiceId }, include: { payments: true } });
      if (!invoice || invoice.status === 'CANCELLED') throw new NotFoundException('Facture introuvable ou annulée.');
      const paid = this.paidOf(invoice.payments);
      const total = toNumber(invoice.amount);
      if (kind === 'PAYMENT' && amount > round2(total - paid)) throw new BadRequestException(`Le paiement dépasse le reste dû (${round2(total - paid)} ${invoice.currency}).`);
      if (kind === 'REFUND' && amount > paid) throw new BadRequestException(`Le remboursement dépasse le montant encaissé (${paid} ${invoice.currency}).`);
      const payment = await tx.platformPayment.create({ data: { clinicId: invoice.clinicId, invoiceId: invoice.id, kind, amount, method, reference: dto.reference?.trim() || null, receivedAt, recordedById: actor.id } });
      const newPaid = round2(paid + (kind === 'REFUND' ? -amount : amount));
      await tx.platformInvoice.update({ where: { id: invoice.id }, data: { status: invoiceStatus({ amount: total, dueAt: invoice.dueAt, status: invoice.status }, newPaid, new Date()) } });
      await this.access.audit(tx, { actorId: actor.id, action: kind === 'REFUND' ? 'REFUND_RECORDED' : 'PAYMENT_RECORDED', clinicId: invoice.clinicId, target: invoice.id, summary: `${kind === 'REFUND' ? 'Remboursement' : 'Paiement'} de ${amount} ${invoice.currency} sur ${invoice.number} (${method})` });
      return payment;
    });
  }

  /** Revenue, receivables and unpaid amounts, by currency. */
  async financeSummary(actorId: string | undefined) {
    const invoices = await this.invoices(actorId);
    const now = new Date();
    const year = now.getUTCFullYear();
    const month = now.getUTCMonth();
    const byCurrency: Record<string, { issued: number; received: number; refunded: number; pending: number; overdue: number; monthRevenue: number; yearRevenue: number }> = {};
    const receivables = new Map<string, { clinicId: string; clinicName: string; currency: string; remaining: number; overdue: number }>();
    const monthly: Record<string, number> = {};
    for (const invoice of invoices) {
      if (invoice.status === 'CANCELLED') continue;
      const bucket = (byCurrency[invoice.currency] ??= { issued: 0, received: 0, refunded: 0, pending: 0, overdue: 0, monthRevenue: 0, yearRevenue: 0 });
      bucket.issued += invoice.amount;
      for (const payment of invoice.payments) {
        const signed = payment.kind === 'REFUND' ? -payment.amount : payment.amount;
        if (payment.kind === 'REFUND') bucket.refunded += payment.amount; else bucket.received += payment.amount;
        const at = new Date(payment.receivedAt);
        if (at.getUTCFullYear() === year) {
          bucket.yearRevenue += signed;
          if (at.getUTCMonth() === month) bucket.monthRevenue += signed;
          if (invoice.currency === 'USD') { const key = `${year}-${String(at.getUTCMonth() + 1).padStart(2, '0')}`; monthly[key] = round2((monthly[key] ?? 0) + signed); }
        }
      }
      if (invoice.remaining > 0) {
        if (invoice.status === 'OVERDUE') bucket.overdue += invoice.remaining; else bucket.pending += invoice.remaining;
        const key = `${invoice.clinicId}:${invoice.currency}`;
        const row = receivables.get(key) ?? { clinicId: invoice.clinicId, clinicName: invoice.clinic.name, currency: invoice.currency, remaining: 0, overdue: 0 };
        row.remaining = round2(row.remaining + invoice.remaining);
        if (invoice.status === 'OVERDUE') row.overdue = round2(row.overdue + invoice.remaining);
        receivables.set(key, row);
      }
    }
    for (const bucket of Object.values(byCurrency)) for (const key of Object.keys(bucket) as Array<keyof typeof bucket>) bucket[key] = round2(bucket[key]);
    return { byCurrency, monthlyUsd: monthly, receivables: [...receivables.values()].sort((a, b) => b.overdue - a.overdue || b.remaining - a.remaining) };
  }

  /** Contractual rules: licences eligible for suspension for non-payment, and licences expiring soon. The owner decides. */
  async billingRules(actorId: string | undefined) {
    await this.access.requireDev(actorId);
    const now = new Date();
    const [licences, invoices] = await Promise.all([
      this.prisma.platformLicence.findMany({ where: { status: { in: ['ACTIVE', 'TRIAL'] } }, include: { plan: true, clinic: { select: { name: true } } } }),
      this.invoices(actorId),
    ]);
    return licences.map((licence) => {
      const open = invoices.filter((invoice) => invoice.clinicId === licence.clinicId && invoice.remaining > 0).map((invoice) => ({ dueAt: invoice.dueAt, remaining: invoice.remaining }));
      const rule = suspensionDue(open, licence.plan.graceDays, now);
      const daysLeft = Math.ceil((licence.endsAt.getTime() - now.getTime()) / DAY_MS);
      return { licenceId: licence.id, clinicId: licence.clinicId, clinicName: licence.clinic.name, plan: licence.plan.name, graceDays: licence.plan.graceDays, suspensionDue: rule.due, daysLate: rule.daysLate, unpaid: round2(open.reduce((sum, row) => sum + row.remaining, 0)), daysLeft, expiringSoon: daysLeft <= 30 };
    }).filter((row) => row.suspensionDue || row.expiringSoon || row.daysLate > 0);
  }
}
