import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { AccountingSourceType, Prisma, RoleSlug } from '@prisma/client';
import { createHash } from 'node:crypto';
import { AuthenticatedActor, ClinicContextService } from '../core/clinic-context.service';
import { PrismaService } from '../prisma/prisma.service';
import { accountLabel, accountNumber, CHART, CLASSES, Line, REVENUE_BY_INVOICE_TYPE, round2, treasuryAccount, trialBalance } from './syscohada';

const FINANCE: RoleSlug[] = [RoleSlug.FINANCE, RoleSlug.ADMIN, RoleSlug.SUPER_ADMIN];
const READERS: RoleSlug[] = [...FINANCE, RoleSlug.MEDICAL_DIRECTOR];
const DAY = 86_400_000;
type Draft = { reference: string; occurredAt: Date; description: string; sourceType: AccountingSourceType; sourceId: string; lines: Line[] };

/**
 * SYSCOHADA accounting: chart of accounts, generation of the draft entries
 * that the operations imply (sales, deposits, supplier invoices and
 * payments, payroll, refunds), general ledger, trial balance and simplified
 * statements. Generated entries are DRAFT: a finance controller posts them,
 * as for the cashier's payments.
 */
@Injectable()
export class AccountingService {
  constructor(private readonly prisma: PrismaService, private readonly clinicContext: ClinicContextService) {}

  private async actor(input: AuthenticatedActor | undefined, roles: RoleSlug[]) {
    const actor = await this.clinicContext.requireOperationalActor(input);
    if (!roles.some((role) => actor.primaryRole === role || actor.roles.includes(role))) throw new ForbiddenException('Comptabilité réservée à la finance et à la direction.');
    return actor;
  }

  private period(query: { from?: string; to?: string }, now = new Date()) {
    const from = query.from ? new Date(query.from) : new Date(now.getFullYear(), 0, 1);
    const to = query.to ? new Date(query.to) : now;
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to <= from) throw new BadRequestException('Période invalide.');
    if (to.getTime() - from.getTime() > 400 * DAY) throw new BadRequestException('Période limitée à un exercice (13 mois).');
    return { from, to };
  }

  chart() {
    return { classes: CLASSES, accounts: CHART };
  }

  /** Draft entries for every operation of the period not yet in the journal (idempotent by reference). */
  async generate(query: { from?: string; to?: string }, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, FINANCE);
    const { from, to } = this.period(query);
    const clinicId = actor.clinicId;
    const inPeriod = { gte: from, lt: to };
    const [invoices, deposits, refundedDeposits, supplierInvoices, supplierPayments, payrolls, refunds] = await Promise.all([
      this.prisma.invoice.findMany({ where: { clinicId, deletedAt: null, issuedAt: inPeriod, status: { not: 'CANCELLED' } }, select: { id: true, type: true, totalAmount: true, issuedAt: true } }),
      this.prisma.patientDeposit.findMany({ where: { clinicId, receivedAt: inPeriod }, select: { id: true, amountCdf: true, method: true, receivedAt: true } }),
      this.prisma.patientDeposit.findMany({ where: { clinicId, refundedAt: inPeriod, refundedCdf: { gt: 0 } }, select: { id: true, refundedCdf: true, refundedAt: true } }),
      this.prisma.supplierInvoice.findMany({ where: { clinicId, status: { in: ['ISSUED', 'PAID'] }, OR: [{ issuedAt: inPeriod }, { issuedAt: null, createdAt: inPeriod }] }, select: { id: true, amount: true, issuedAt: true, createdAt: true, supplier: { select: { name: true } } } }),
      this.prisma.supplierPayment.findMany({ where: { clinicId, paidAt: inPeriod }, select: { id: true, amount: true, method: true, paidAt: true, supplier: { select: { name: true } } } }),
      this.prisma.payroll.findMany({ where: { status: 'PAID', paidAt: inPeriod, employee: { clinicId } }, select: { id: true, grossAmount: true, netAmount: true, paidAt: true, paymentMethod: true, employee: { select: { firstName: true, lastName: true } } } }),
      this.prisma.refundRequest.findMany({ where: { clinicId, status: 'EXECUTED', executedAt: inPeriod }, select: { id: true, amount: true, executedAt: true } }),
    ]);
    const n = (value: Prisma.Decimal | number | null) => round2(Number(value ?? 0));
    const drafts: Draft[] = [
      ...invoices.map((row) => ({ reference: `INV-${row.id}`, occurredAt: row.issuedAt, description: `Facture patient ${row.id}`, sourceType: 'INVOICE' as const, sourceId: row.id, lines: [
        { account: '411-CLIENTS', label: `Facture ${row.id}`, debit: n(row.totalAmount), credit: 0 },
        { account: REVENUE_BY_INVOICE_TYPE[row.type] ?? '7068-AUTRES-PRESTATIONS', label: `Facture ${row.id}`, debit: 0, credit: n(row.totalAmount) },
      ] })),
      ...deposits.map((row) => ({ reference: `DEP-${row.id}`, occurredAt: row.receivedAt, description: 'Caution reçue', sourceType: 'DEPOSIT' as const, sourceId: row.id, lines: [
        { account: treasuryAccount(row.method), label: 'Caution reçue', debit: n(row.amountCdf), credit: 0 },
        { account: '4191-AVANCES-RECUES', label: 'Caution reçue', debit: 0, credit: n(row.amountCdf) },
      ] })),
      ...refundedDeposits.map((row) => ({ reference: `DEPR-${row.id}`, occurredAt: row.refundedAt!, description: 'Remboursement du reliquat de caution', sourceType: 'REFUND' as const, sourceId: row.id, lines: [
        { account: '4191-AVANCES-RECUES', label: 'Reliquat de caution remboursé', debit: n(row.refundedCdf), credit: 0 },
        { account: '571-CAISSE', label: 'Reliquat de caution remboursé', debit: 0, credit: n(row.refundedCdf) },
      ] })),
      ...supplierInvoices.map((row) => ({ reference: `SINV-${row.id}`, occurredAt: row.issuedAt ?? row.createdAt, description: `Facture fournisseur ${row.supplier.name}`, sourceType: 'SUPPLIER_INVOICE' as const, sourceId: row.id, lines: [
        { account: '601-ACHATS-MEDICAMENTS', label: `Achat ${row.supplier.name}`, debit: n(row.amount), credit: 0 },
        { account: '401-FOURNISSEURS', label: `Achat ${row.supplier.name}`, debit: 0, credit: n(row.amount) },
      ] })),
      ...supplierPayments.map((row) => ({ reference: `SPAY-${row.id}`, occurredAt: row.paidAt, description: `Règlement fournisseur ${row.supplier.name}`, sourceType: 'SUPPLIER_PAYMENT' as const, sourceId: row.id, lines: [
        { account: '401-FOURNISSEURS', label: `Règlement ${row.supplier.name}`, debit: n(row.amount), credit: 0 },
        { account: treasuryAccount(row.method), label: `Règlement ${row.supplier.name}`, debit: 0, credit: n(row.amount) },
      ] })),
      ...payrolls.map((row) => {
        const gross = n(row.grossAmount); const net = n(row.netAmount); const held = round2(gross - net);
        const who = `${row.employee.lastName} ${row.employee.firstName}`;
        const lines: Line[] = [{ account: '661-REMUNERATIONS', label: `Salaire ${who}`, debit: gross, credit: 0 }];
        if (held > 0) lines.push({ account: '4471-RETENUES-SUR-SALAIRES', label: `Retenues ${who}`, debit: 0, credit: held });
        lines.push({ account: treasuryAccount(row.paymentMethod), label: `Paie ${who}`, debit: 0, credit: net });
        return { reference: `PAIE-${row.id}`, occurredAt: row.paidAt!, description: `Paie ${who}`, sourceType: 'PAYROLL' as const, sourceId: row.id, lines };
      }),
      ...refunds.map((row) => ({ reference: `RFD-${row.id}`, occurredAt: row.executedAt!, description: 'Remboursement patient', sourceType: 'REFUND' as const, sourceId: row.id, lines: [
        { account: '411-CLIENTS', label: 'Remboursement patient', debit: n(row.amount), credit: 0 },
        { account: '571-CAISSE', label: 'Remboursement patient', debit: 0, credit: n(row.amount) },
      ] })),
    ].filter((draft) => draft.lines.every((line) => line.debit >= 0 && line.credit >= 0) && draft.lines.some((line) => line.debit > 0));

    const existing = new Set((await this.prisma.accountingJournalEntry.findMany({ where: { clinicId, reference: { in: drafts.map((draft) => draft.reference) } }, select: { reference: true } })).map((row) => row.reference));
    const created: Record<string, number> = {};
    for (const draft of drafts) {
      if (existing.has(draft.reference)) continue;
      // Each draft carries its own fingerprint; posting follows the journal's usual second-controller rule.
      const entryHash = createHash('sha256').update(`DRAFT|${clinicId}|${draft.reference}|${JSON.stringify(draft.lines)}`).digest('hex');
      try {
        await this.prisma.accountingJournalEntry.create({ data: { clinicId, reference: draft.reference, occurredAt: draft.occurredAt, description: draft.description, sourceType: draft.sourceType, sourceId: draft.sourceId, entryHash, createdById: actor.id, lines: { create: draft.lines } } });
        created[draft.sourceType] = (created[draft.sourceType] ?? 0) + 1;
      } catch (error) {
        if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) throw error;
      }
    }
    await this.prisma.auditTrail.create({ data: { actorId: actor.id, entity: 'AccountingJournalEntry', entityId: clinicId, action: 'CREATE', after: { event: 'GENERATED', from, to, created } } });
    return { from, to, created, skipped: existing.size, total: Object.values(created).reduce((a, b) => a + b, 0) };
  }

  private async lines(clinicId: string, where: Prisma.AccountingJournalEntryWhereInput, includeDrafts: boolean) {
    return this.prisma.accountingJournalLine.findMany({
      where: { entry: { clinicId, ...where, status: includeDrafts ? { in: ['POSTED', 'DRAFT'] } : 'POSTED' } },
      select: { account: true, label: true, debit: true, credit: true, entry: { select: { id: true, reference: true, occurredAt: true, description: true, status: true } } },
      orderBy: [{ entry: { occurredAt: 'asc' } }, { createdAt: 'asc' }],
    });
  }

  /** General ledger of one account (number prefix), with opening balance and running balance. */
  async ledger(query: { account?: string; from?: string; to?: string; drafts?: string }, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, READERS);
    const { from, to } = this.period(query);
    const prefix = accountNumber(String(query.account ?? ''));
    if (!prefix) throw new BadRequestException('Indiquez un numéro de compte (ex. 571).');
    const drafts = query.drafts === 'true';
    const filter = (rows: Awaited<ReturnType<AccountingService['lines']>>) => rows.filter((row) => (accountNumber(row.account) ?? '').startsWith(prefix));
    const before = filter(await this.lines(actor.clinicId, { occurredAt: { lt: from } }, drafts));
    const within = filter(await this.lines(actor.clinicId, { occurredAt: { gte: from, lt: to } }, drafts));
    const opening = round2(before.reduce((sum, row) => sum + Number(row.debit) - Number(row.credit), 0));
    let balance = opening;
    const movements = within.map((row) => {
      balance = round2(balance + Number(row.debit) - Number(row.credit));
      return { date: row.entry.occurredAt, reference: row.entry.reference, description: row.entry.description, account: row.account, label: row.label, debit: Number(row.debit), credit: Number(row.credit), balance, status: row.entry.status };
    });
    return { account: prefix, label: accountLabel(prefix), from, to, opening, closing: balance, totalDebit: round2(movements.reduce((s, r) => s + r.debit, 0)), totalCredit: round2(movements.reduce((s, r) => s + r.credit, 0)), movements };
  }

  /** Trial balance (balance générale) and simplified statements of the period. */
  async balance(query: { from?: string; to?: string; drafts?: string }, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, READERS);
    const { from, to } = this.period(query);
    const drafts = query.drafts === 'true';
    const rows = await this.lines(actor.clinicId, { occurredAt: { gte: from, lt: to } }, drafts);
    const balance = trialBalance(rows.map((row) => ({ account: row.account, debit: Number(row.debit), credit: Number(row.credit) })));
    const sum = (filter: (number: string) => boolean, side: 'debit' | 'credit') => round2(balance.filter((row) => filter(row.number)).reduce((s, row) => s + (side === 'debit' ? row.debit - row.credit : row.credit - row.debit), 0));
    const charges = sum((number) => number.startsWith('6'), 'debit');
    const products = sum((number) => number.startsWith('7'), 'credit');
    const pending = await this.prisma.accountingJournalEntry.count({ where: { clinicId: actor.clinicId, status: 'DRAFT', occurredAt: { gte: from, lt: to } } });
    return {
      from, to, includesDrafts: drafts, draftsPending: pending, accounts: balance,
      totals: { debit: round2(balance.reduce((s, r) => s + r.debit, 0)), credit: round2(balance.reduce((s, r) => s + r.credit, 0)), debitBalance: round2(balance.reduce((s, r) => s + r.debitBalance, 0)), creditBalance: round2(balance.reduce((s, r) => s + r.creditBalance, 0)) },
      income: { products, charges, result: round2(products - charges), productsByAccount: balance.filter((row) => row.number.startsWith('7')).map((row) => ({ number: row.number, label: row.label, amount: round2(row.credit - row.debit) })), chargesByAccount: balance.filter((row) => row.number.startsWith('6')).map((row) => ({ number: row.number, label: row.label, amount: round2(row.debit - row.credit) })) },
      treasury: { cash: sum((number) => number.startsWith('57'), 'debit'), bank: sum((number) => number.startsWith('52'), 'debit') },
      receivables: { patients: sum((number) => number.startsWith('411') && !number.startsWith('4111'), 'debit'), thirdPartyPayers: sum((number) => number.startsWith('4111'), 'debit'), depositsHeld: sum((number) => number.startsWith('4191'), 'credit') },
      payables: { suppliers: sum((number) => number.startsWith('40'), 'credit'), withheld: sum((number) => number.startsWith('447'), 'credit') },
      uncoded: balance.filter((row) => row.number === 'NON-CODÉ').length,
    };
  }
}
