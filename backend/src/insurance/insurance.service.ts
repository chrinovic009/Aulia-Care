import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, RoleSlug } from '@prisma/client';
import { createHash } from 'node:crypto';
import { AuthenticatedActor, ClinicContextService } from '../core/clinic-context.service';
import { PrismaService } from '../prisma/prisma.service';
import { treasuryAccount } from '../accounting/syscohada';

const FINANCE: RoleSlug[] = [RoleSlug.FINANCE, RoleSlug.ADMIN, RoleSlug.SUPER_ADMIN];
const DAY = 86_400_000;
const csvCell = (value: unknown) => { const text = String(value ?? ''); return /[",;\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text; };

/**
 * Insurance and mutual-fund claims (tiers payant): claims built from the
 * amounts settled "by insurance" at the cash desk, grouped per insurer into
 * a monthly bordereau, submitted, decided (accepted, partly accepted or
 * rejected) and paid. Each decision and payment prepares the journal entry.
 */
@Injectable()
export class InsuranceService {
  constructor(private readonly prisma: PrismaService, private readonly clinicContext: ClinicContextService) {}

  private async actor(input?: AuthenticatedActor) {
    const actor = await this.clinicContext.requireOperationalActor(input);
    if (!FINANCE.some((role) => actor.primaryRole === role || actor.roles.includes(role))) throw new ForbiddenException('Tiers payant géré par la finance.');
    return actor;
  }

  private async draftEntry(tx: Prisma.TransactionClient, clinicId: string, actorId: string, reference: string, description: string, sourceType: 'PAYMENT' | 'MANUAL_ADJUSTMENT', sourceId: string, lines: Array<{ account: string; label: string; debit: number; credit: number }>) {
    if (await tx.accountingJournalEntry.findFirst({ where: { clinicId, reference }, select: { id: true } })) return;
    const entryHash = createHash('sha256').update(`DRAFT|${clinicId}|${reference}|${JSON.stringify(lines)}`).digest('hex');
    await tx.accountingJournalEntry.create({ data: { clinicId, reference, occurredAt: new Date(), description, sourceType, sourceId, entryHash, createdById: actorId, lines: { create: lines } } });
  }

  /** Claims for the insurance settlements of the period that have none yet. */
  async generate(query: { from?: string; to?: string }, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput);
    const to = query.to ? new Date(query.to) : new Date();
    const from = query.from ? new Date(query.from) : new Date(to.getTime() - 31 * DAY);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to <= from) throw new BadRequestException('Période invalide.');
    const payments = await this.prisma.payment.findMany({ where: { clinicId: actor.clinicId, deletedAt: null, method: 'INSURANCE', paidAt: { gte: from, lt: to } }, select: { id: true, amount: true, paidAt: true, invoice: { select: { id: true, patientId: true } } } });
    const claimed = new Set((await this.prisma.insuranceClaim.findMany({ where: { deletedAt: null, invoiceId: { in: payments.map((row) => row.invoice.id) } }, select: { invoiceId: true } })).map((row) => row.invoiceId));
    const created: string[] = []; const withoutPolicy: string[] = [];
    for (const payment of payments) {
      if (claimed.has(payment.invoice.id)) continue;
      const policy = await this.prisma.insurancePolicy.findFirst({ where: { patientId: payment.invoice.patientId, deletedAt: null, status: 'ACTIVE', effectiveDate: { lte: payment.paidAt }, OR: [{ expiryDate: null }, { expiryDate: { gte: payment.paidAt } }] }, orderBy: { effectiveDate: 'desc' }, select: { id: true } });
      if (!policy) { withoutPolicy.push(payment.invoice.id); continue; }
      const claim = await this.prisma.insuranceClaim.create({ data: { policyId: policy.id, patientId: payment.invoice.patientId, invoiceId: payment.invoice.id, amountClaimed: payment.amount, status: 'DRAFT', processedById: actor.id } });
      claimed.add(payment.invoice.id); created.push(claim.id);
    }
    return { created: created.length, withoutPolicy };
  }

  async list(query: { status?: string; insuranceId?: string }, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput);
    const rows = await this.prisma.insuranceClaim.findMany({
      where: { deletedAt: null, patient: { clinicId: actor.clinicId }, ...(query.status ? { status: query.status as never } : {}), ...(query.insuranceId ? { policy: { insuranceId: query.insuranceId } } : {}) },
      orderBy: { createdAt: 'desc' }, take: 500,
      include: { patient: { select: { id: true, firstName: true, lastName: true } }, policy: { select: { policyNumber: true, holderName: true, insurance: { select: { id: true, name: true } } } }, invoice: { select: { id: true, issuedAt: true, totalAmount: true } } },
    });
    const byInsurer = new Map<string, { insuranceId: string; name: string; claimed: number; approved: number; pending: number; count: number }>();
    for (const row of rows) {
      const key = row.policy.insurance.id;
      const current = byInsurer.get(key) ?? { insuranceId: key, name: row.policy.insurance.name, claimed: 0, approved: 0, pending: 0, count: 0 };
      current.claimed += Number(row.amountClaimed); current.approved += Number(row.amountApproved ?? 0); current.count += 1;
      if (['DRAFT', 'SUBMITTED', 'IN_REVIEW'].includes(row.status)) current.pending += Number(row.amountClaimed);
      byInsurer.set(key, current);
    }
    return { claims: rows, byInsurer: [...byInsurer.values()] };
  }

  async submit(ids: string[] | undefined, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput);
    if (!Array.isArray(ids) || !ids.length) throw new BadRequestException('Sélectionnez les demandes à transmettre.');
    const result = await this.prisma.insuranceClaim.updateMany({ where: { id: { in: ids }, status: 'DRAFT', patient: { clinicId: actor.clinicId } }, data: { status: 'SUBMITTED', submittedAt: new Date(), processedById: actor.id } });
    return { submitted: result.count };
  }

  /** Insurer's decision. What the insurer does not cover goes back to the patient's account. */
  async decide(id: string, input: { amountApproved?: number; rejectionReason?: string }, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput);
    const claim = await this.prisma.insuranceClaim.findFirst({ where: { id, deletedAt: null, patient: { clinicId: actor.clinicId } } });
    if (!claim) throw new NotFoundException('Demande introuvable.');
    if (!['SUBMITTED', 'IN_REVIEW'].includes(claim.status)) throw new ConflictException('Seule une demande transmise peut recevoir une décision.');
    const claimed = Number(claim.amountClaimed);
    const approved = Number(input.amountApproved ?? 0);
    if (!Number.isFinite(approved) || approved < 0 || approved > claimed) throw new BadRequestException('Montant accepté entre 0 et le montant réclamé.');
    const reason = input.rejectionReason?.trim();
    if (approved < claimed && !reason) throw new BadRequestException('Motif du rejet (total ou partiel) requis.');
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.insuranceClaim.update({ where: { id }, data: { status: approved > 0 ? 'APPROVED' : 'REJECTED', amountApproved: approved, rejectionReason: reason || null, decidedAt: new Date(), decision: 'MANUAL', processedById: actor.id } });
      const refused = Math.round((claimed - approved) * 100) / 100;
      if (refused > 0) {
        await this.draftEntry(tx, actor.clinicId, actor.id, `CLM-REJ-${id}`, `Part non prise en charge par l’assureur (demande ${id})`, 'MANUAL_ADJUSTMENT', id, [
          { account: '411-CLIENTS', label: 'Part refusée par l’assureur, à charge du patient', debit: refused, credit: 0 },
          { account: '4111-TIERS-PAYANTS', label: 'Part refusée par l’assureur', debit: 0, credit: refused },
        ]);
        if (claim.invoiceId) await tx.invoice.update({ where: { id: claim.invoiceId }, data: { balanceDue: { increment: refused }, status: 'PARTIALLY_PAID' } });
      }
      return updated;
    });
  }

  async markPaid(id: string, input: { method?: string; reference?: string }, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput);
    const claim = await this.prisma.insuranceClaim.findFirst({ where: { id, deletedAt: null, patient: { clinicId: actor.clinicId } } });
    if (!claim) throw new NotFoundException('Demande introuvable.');
    if (claim.status !== 'APPROVED') throw new ConflictException('Seule une demande acceptée peut être réglée.');
    const amount = Number(claim.amountApproved ?? 0);
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.insuranceClaim.update({ where: { id }, data: { status: 'PAID', processedById: actor.id } });
      await this.draftEntry(tx, actor.clinicId, actor.id, `CLM-PAY-${id}`, `Règlement de l’assureur${input.reference ? ` (${input.reference.trim().slice(0, 60)})` : ''}`, 'PAYMENT', id, [
        { account: treasuryAccount(input.method ?? 'BANK_TRANSFER'), label: 'Règlement assureur', debit: amount, credit: 0 },
        { account: '4111-TIERS-PAYANTS', label: 'Règlement assureur', debit: 0, credit: amount },
      ]);
      return updated;
    });
  }

  /** Monthly bordereau of one insurer (CSV). */
  async bordereau(insuranceId: string, month: string | undefined, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput);
    const match = /^(\d{4})-(\d{2})$/.exec(month ?? '');
    if (!match) throw new BadRequestException('Mois au format AAAA-MM.');
    const from = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 1)); const to = new Date(Date.UTC(Number(match[1]), Number(match[2]), 1));
    const insurance = await this.prisma.insurance.findUnique({ where: { id: insuranceId }, select: { name: true } });
    if (!insurance) throw new NotFoundException('Assureur introuvable.');
    const rows = await this.prisma.insuranceClaim.findMany({ where: { deletedAt: null, patient: { clinicId: actor.clinicId }, policy: { insuranceId }, createdAt: { gte: from, lt: to } }, orderBy: { createdAt: 'asc' }, include: { patient: { select: { firstName: true, lastName: true } }, policy: { select: { policyNumber: true, holderName: true } }, invoice: { select: { id: true, issuedAt: true } } } });
    const lines = ['assureur,mois,numero_adherent,titulaire,patient,facture,date_facture,montant_reclame,statut,montant_accepte,motif_rejet',
      ...rows.map((row) => [insurance.name, month, row.policy.policyNumber, row.policy.holderName ?? '', `${row.patient.lastName} ${row.patient.firstName}`, row.invoice?.id ?? '', row.invoice?.issuedAt.toISOString().slice(0, 10) ?? '', Number(row.amountClaimed), row.status, row.amountApproved == null ? '' : Number(row.amountApproved), row.rejectionReason ?? ''].map(csvCell).join(','))];
    const total = rows.reduce((sum, row) => sum + Number(row.amountClaimed), 0);
    return { filename: `bordereau-${insurance.name.replace(/[^A-Za-z0-9]+/g, '-')}-${month}.csv`, csv: lines.join('\n'), count: rows.length, total };
  }

  async insurers(actorInput?: AuthenticatedActor) {
    await this.actor(actorInput);
    return this.prisma.insurance.findMany({ where: { deletedAt: null }, orderBy: { name: 'asc' }, select: { id: true, name: true, type: true } });
  }
}
