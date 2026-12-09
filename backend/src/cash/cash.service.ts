import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, RoleSlug } from '@prisma/client';
import { AuthenticatedActor, ClinicContextService } from '../core/clinic-context.service';
import { PrismaService } from '../prisma/prisma.service';
import { PaymentsService } from '../billing/payments.service';
import { ageBucket, expectedCash, round2, toCdf, type Currency, type Movement } from './cash-rules';
import { clinicToday, rateOfDay } from './exchange-rate';

const CASHIERS: RoleSlug[] = [RoleSlug.CASHIER, RoleSlug.FINANCE, RoleSlug.ADMIN];
const FINANCE: RoleSlug[] = [RoleSlug.FINANCE, RoleSlug.ADMIN, RoleSlug.SUPER_ADMIN];
const num = (value: Prisma.Decimal | number | null | undefined) => (value === null || value === undefined ? 0 : Number(value));
const currencyOf = (value: unknown): Currency => (value === 'USD' ? 'USD' : 'CDF');

/**
 * Cash desk: the rate of the day, the cashier's session (opening float,
 * counted closing, variance, hand-over to finance), deposits taken at
 * admission and the receivables.
 */
@Injectable()
export class CashService {
  constructor(private readonly prisma: PrismaService, private readonly clinicContext: ClinicContextService, private readonly payments: PaymentsService) {}

  private async actor(input: AuthenticatedActor | undefined, roles: RoleSlug[], message: string) {
    const actor = await this.clinicContext.requireOperationalActor(input);
    if (!roles.some((role) => actor.primaryRole === role || actor.roles.includes(role))) throw new ForbiddenException(message);
    return actor;
  }

  async rate(actorInput?: AuthenticatedActor) {
    const actor = await this.clinicContext.requireOperationalActor(actorInput);
    return rateOfDay(this.prisma, actor.clinicId);
  }

  async setRate(usdToCdf: number, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, FINANCE, 'Le taux du jour est fixé par la finance ou l’administration.');
    if (!Number.isFinite(usdToCdf) || usdToCdf < 100 || usdToCdf > 100000) throw new BadRequestException('Taux USD/CDF invalide.');
    const day = await clinicToday(this.prisma, actor.clinicId);
    await this.prisma.exchangeRate.upsert({ where: { clinicId_day: { clinicId: actor.clinicId, day } }, create: { clinicId: actor.clinicId, day, usdToCdf, setById: actor.id }, update: { usdToCdf, setById: actor.id } });
    await this.prisma.auditTrail.create({ data: { actorId: actor.id, entity: 'ExchangeRate', entityId: actor.clinicId, action: 'UPDATE', after: { day: day.toISOString().slice(0, 10), usdToCdf } } });
    return rateOfDay(this.prisma, actor.clinicId);
  }

  /* ----- Sessions ----- */

  private async movements(sessionId: string): Promise<Movement[]> {
    const [payments, deposits, refunds] = await Promise.all([
      this.prisma.payment.findMany({ where: { cashSessionId: sessionId, method: 'CASH', deletedAt: null }, select: { currency: true, amount: true, paidAmount: true } }),
      this.prisma.patientDeposit.findMany({ where: { cashSessionId: sessionId, method: 'CASH' }, select: { currency: true, paidAmount: true } }),
      this.prisma.patientDeposit.findMany({ where: { refundSessionId: sessionId, refundedCdf: { not: null } }, select: { currency: true, refundedCdf: true, exchangeRate: true } }),
    ]);
    return [
      ...payments.map((row) => ({ currency: row.currency, amount: row.currency === 'USD' ? num(row.paidAmount) : num(row.amount), direction: 'IN' as const })),
      ...deposits.map((row) => ({ currency: row.currency, amount: num(row.paidAmount), direction: 'IN' as const })),
      ...refunds.map((row) => ({ currency: row.currency, amount: row.currency === 'USD' ? round2(num(row.refundedCdf) / num(row.exchangeRate)) : num(row.refundedCdf), direction: 'OUT' as const })),
    ];
  }

  private async view(session: { id: string; status: string; openedAt: Date; openingCdf: Prisma.Decimal; openingUsd: Prisma.Decimal; closedAt: Date | null; countedCdf: Prisma.Decimal | null; countedUsd: Prisma.Decimal | null; varianceCdf: Prisma.Decimal | null; varianceUsd: Prisma.Decimal | null; expectedCdf: Prisma.Decimal | null; expectedUsd: Prisma.Decimal | null; closingNote: string | null; handedAt: Date | null; cashierId: string }) {
    const movements = await this.movements(session.id);
    const expected = session.status === 'OPEN' ? expectedCash({ CDF: num(session.openingCdf), USD: num(session.openingUsd) }, movements) : { CDF: num(session.expectedCdf), USD: num(session.expectedUsd) };
    const count = await this.prisma.payment.count({ where: { cashSessionId: session.id, deletedAt: null } });
    return {
      id: session.id, status: session.status, cashierId: session.cashierId, openedAt: session.openedAt, closedAt: session.closedAt, handedAt: session.handedAt,
      opening: { CDF: num(session.openingCdf), USD: num(session.openingUsd) }, expected,
      counted: session.countedCdf === null ? null : { CDF: num(session.countedCdf), USD: num(session.countedUsd) },
      variance: session.varianceCdf === null ? null : { CDF: num(session.varianceCdf), USD: num(session.varianceUsd) },
      paymentsCount: count, closingNote: session.closingNote,
    };
  }

  async mySession(actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, CASHIERS, 'Réservé à la caisse.');
    const session = await this.prisma.cashSession.findFirst({ where: { cashierId: actor.id, status: 'OPEN' } });
    return { session: session ? await this.view(session) : null, rate: await rateOfDay(this.prisma, actor.clinicId) };
  }

  async open(input: { openingCdf?: number; openingUsd?: number }, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, CASHIERS, 'Réservé à la caisse.');
    const openingCdf = round2(Number(input.openingCdf ?? 0));
    const openingUsd = round2(Number(input.openingUsd ?? 0));
    if (openingCdf < 0 || openingUsd < 0 || !Number.isFinite(openingCdf) || !Number.isFinite(openingUsd)) throw new BadRequestException('Fonds de caisse invalide.');
    if (await this.prisma.cashSession.findFirst({ where: { cashierId: actor.id, status: 'OPEN' }, select: { id: true } })) throw new ConflictException('Votre caisse est déjà ouverte.');
    const session = await this.prisma.cashSession.create({ data: { clinicId: actor.clinicId, cashierId: actor.id, openingCdf, openingUsd } });
    return this.view(session);
  }

  async close(sessionId: string, input: { countedCdf?: number; countedUsd?: number; note?: string }, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, CASHIERS, 'Réservé à la caisse.');
    const session = await this.prisma.cashSession.findFirst({ where: { id: sessionId, clinicId: actor.clinicId } });
    if (!session) throw new NotFoundException('Session de caisse introuvable.');
    if (session.cashierId !== actor.id) throw new ForbiddenException('Seul le caissier de la session la clôture.');
    if (session.status !== 'OPEN') throw new ConflictException('Cette caisse est déjà clôturée.');
    const countedCdf = round2(Number(input.countedCdf));
    const countedUsd = round2(Number(input.countedUsd ?? 0));
    if (!Number.isFinite(countedCdf) || countedCdf < 0 || !Number.isFinite(countedUsd) || countedUsd < 0) throw new BadRequestException('Saisissez l’argent compté dans la caisse.');
    const expected = expectedCash({ CDF: num(session.openingCdf), USD: num(session.openingUsd) }, await this.movements(session.id));
    const varianceCdf = round2(countedCdf - expected.CDF);
    const varianceUsd = round2(countedUsd - expected.USD);
    if ((varianceCdf !== 0 || varianceUsd !== 0) && !input.note?.trim()) throw new BadRequestException(`Écart constaté (${varianceCdf} CDF, ${varianceUsd} USD) : expliquez-le avant de clôturer.`);
    const closed = await this.prisma.cashSession.update({
      where: { id: session.id },
      data: { status: 'CLOSED', closedAt: new Date(), expectedCdf: expected.CDF, expectedUsd: expected.USD, countedCdf, countedUsd, varianceCdf, varianceUsd, closingNote: input.note?.trim() || null },
    });
    await this.prisma.auditTrail.create({ data: { actorId: actor.id, entity: 'CashSession', entityId: session.id, action: 'UPDATE', after: { event: 'CASH_CLOSED', expected, counted: { CDF: countedCdf, USD: countedUsd }, variance: { CDF: varianceCdf, USD: varianceUsd } } } });
    return this.view(closed);
  }

  /** Finance confirms it received the cash of a closed session. */
  async handOver(sessionId: string, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, FINANCE, 'La remise de caisse est reçue par la finance.');
    const session = await this.prisma.cashSession.findFirst({ where: { id: sessionId, clinicId: actor.clinicId } });
    if (!session) throw new NotFoundException('Session de caisse introuvable.');
    if (session.status !== 'CLOSED') throw new ConflictException('La caisse doit être clôturée avant la remise.');
    if (session.cashierId === actor.id) throw new ForbiddenException('La remise est reçue par une autre personne que le caissier.');
    return this.view(await this.prisma.cashSession.update({ where: { id: session.id }, data: { status: 'HANDED_OVER', handedToId: actor.id, handedAt: new Date() } }));
  }

  async sessions(days: number | undefined, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, FINANCE, 'Réservé à la finance et à l’administration.');
    const since = new Date(Date.now() - Math.min(90, Math.max(1, Number(days) || 14)) * 86_400_000);
    const rows = await this.prisma.cashSession.findMany({ where: { clinicId: actor.clinicId, openedAt: { gte: since } }, orderBy: { openedAt: 'desc' }, take: 200, include: { cashier: { select: { displayName: true, firstName: true, lastName: true } } } });
    return Promise.all(rows.map(async (row) => ({ ...(await this.view(row)), cashier: row.cashier.displayName || `${row.cashier.firstName} ${row.cashier.lastName}` })));
  }

  /* ----- Deposits (caution) ----- */

  async receiveDeposit(input: { patientId?: string; hospitalizationId?: string; currency?: string; paidAmount?: number; method?: string; note?: string }, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, CASHIERS, 'Les cautions sont encaissées par la caisse.');
    const patient = await this.prisma.patient.findFirst({ where: { id: String(input.patientId ?? ''), clinicId: actor.clinicId, deletedAt: null }, select: { id: true } });
    if (!patient) throw new NotFoundException('Patient introuvable dans votre établissement.');
    const currency = currencyOf(input.currency);
    const rate = currency === 'USD' ? (await rateOfDay(this.prisma, actor.clinicId))?.usdToCdf ?? null : null;
    let amountCdf: number;
    try { amountCdf = toCdf(Number(input.paidAmount), currency, rate); } catch (error) { throw new BadRequestException((error as Error).message); }
    const method = ['CASH', 'MOBILE_MONEY', 'AIRTEL_MONEY', 'M_PESA', 'BANK_TRANSFER'].includes(String(input.method)) ? (input.method as 'CASH') : 'CASH';
    const session = await this.prisma.cashSession.findFirst({ where: { cashierId: actor.id, status: 'OPEN' }, select: { id: true } });
    if (method === 'CASH' && !session) throw new ConflictException('Ouvrez votre caisse avant d’encaisser une caution en espèces.');
    return this.prisma.patientDeposit.create({
      data: { clinicId: actor.clinicId, patientId: patient.id, hospitalizationId: input.hospitalizationId || null, amountCdf, currency, paidAmount: round2(Number(input.paidAmount)), exchangeRate: rate, method, receivedById: actor.id, cashSessionId: session?.id ?? null, note: input.note?.trim() || null },
    });
  }

  async deposits(patientId: string | undefined, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, [...CASHIERS, RoleSlug.SUPER_ADMIN, RoleSlug.RECEPTIONIST], 'Réservé à la caisse et à la finance.');
    const rows = await this.prisma.patientDeposit.findMany({ where: { clinicId: actor.clinicId, ...(patientId ? { patientId } : { status: 'HELD' }) }, orderBy: { receivedAt: 'desc' }, take: 200, include: { patient: { select: { id: true, firstName: true, lastName: true } } } });
    return rows.map((row) => ({ ...row, remainingCdf: round2(num(row.amountCdf) - num(row.usedCdf) - num(row.refundedCdf)) }));
  }

  /** Uses the deposit against an invoice of the same patient (recorded as a DEPOSIT payment). */
  async applyDeposit(depositId: string, invoiceId: string, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, CASHIERS, 'Réservé à la caisse.');
    const deposit = await this.prisma.patientDeposit.findFirst({ where: { id: depositId, clinicId: actor.clinicId } });
    if (!deposit || deposit.status !== 'HELD') throw new NotFoundException('Caution introuvable ou déjà soldée.');
    const invoice = await this.prisma.invoice.findFirst({ where: { id: invoiceId, clinicId: actor.clinicId, patientId: deposit.patientId, deletedAt: null }, select: { id: true, balanceDue: true } });
    if (!invoice) throw new NotFoundException('Facture du même patient introuvable.');
    const remaining = round2(num(deposit.amountCdf) - num(deposit.usedCdf));
    const amount = Math.min(remaining, num(invoice.balanceDue));
    if (amount <= 0) throw new BadRequestException('Rien à imputer : caution épuisée ou facture soldée.');
    await this.payments.createPayment({ invoiceId: invoice.id, amount, method: 'DEPOSIT', reference: `CAUTION-${deposit.id.slice(0, 8)}`, note: 'Imputé sur la caution' }, actor.id);
    const used = round2(num(deposit.usedCdf) + amount);
    return this.prisma.patientDeposit.update({ where: { id: deposit.id }, data: { usedCdf: used, status: used >= num(deposit.amountCdf) ? 'USED' : 'HELD' } });
  }

  /** Gives back what was not used, in the currency of the deposit and at its rate. */
  async refundDeposit(depositId: string, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, CASHIERS, 'Réservé à la caisse.');
    const deposit = await this.prisma.patientDeposit.findFirst({ where: { id: depositId, clinicId: actor.clinicId } });
    if (!deposit || deposit.status !== 'HELD') throw new NotFoundException('Caution introuvable ou déjà soldée.');
    const remaining = round2(num(deposit.amountCdf) - num(deposit.usedCdf));
    if (remaining <= 0) throw new BadRequestException('Rien à rembourser.');
    const session = await this.prisma.cashSession.findFirst({ where: { cashierId: actor.id, status: 'OPEN' }, select: { id: true } });
    if (deposit.method === 'CASH' && !session) throw new ConflictException('Ouvrez votre caisse pour rembourser en espèces.');
    return this.prisma.patientDeposit.update({ where: { id: deposit.id }, data: { status: 'REFUNDED', refundedCdf: remaining, refundedAt: new Date(), refundedById: actor.id, refundSessionId: session?.id ?? null } });
  }

  /* ----- Receivables ----- */

  async receivables(actorInput?: AuthenticatedActor, now = new Date()) {
    const actor = await this.actor(actorInput, [...FINANCE, RoleSlug.CASHIER], 'Réservé à la finance et à la caisse.');
    const rows = await this.prisma.invoice.findMany({
      where: { clinicId: actor.clinicId, deletedAt: null, status: { in: ['PENDING', 'ISSUED', 'PARTIALLY_PAID'] }, balanceDue: { gt: 0 } },
      select: { id: true, type: true, issuedAt: true, totalAmount: true, balanceDue: true, remarks: true, patient: { select: { id: true, firstName: true, lastName: true, phone: true } } },
      orderBy: { issuedAt: 'asc' }, take: 2000,
    });
    const buckets = { '0-30': 0, '31-60': 0, '61-90': 0, '90+': 0 };
    const byPatient = new Map<string, { patientId: string; name: string; phone: string | null; total: number; oldest: Date; invoices: number }>();
    for (const row of rows) {
      const due = num(row.balanceDue);
      buckets[ageBucket(row.issuedAt, now)] = round2(buckets[ageBucket(row.issuedAt, now)] + due);
      const entry = byPatient.get(row.patient.id) ?? { patientId: row.patient.id, name: `${row.patient.firstName} ${row.patient.lastName}`, phone: row.patient.phone, total: 0, oldest: row.issuedAt, invoices: 0 };
      entry.total = round2(entry.total + due); entry.invoices += 1; if (row.issuedAt < entry.oldest) entry.oldest = row.issuedAt;
      byPatient.set(row.patient.id, entry);
    }
    return { total: round2(Object.values(buckets).reduce((sum, value) => sum + value, 0)), buckets, patients: [...byPatient.values()].sort((a, b) => b.total - a.total).slice(0, 300) };
  }
}
