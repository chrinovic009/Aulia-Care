import { Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { chargeInvoiceToSubscription } from '../billing/subscription-coverage';
import { AuthenticatedActor, ClinicContextService } from '../core/clinic-context.service';
import { PrismaService } from '../prisma/prisma.service';
import { StayChargeKind, stayCharge, stayEstimate } from './stay-billing';

type Db = Prisma.TransactionClient;

const STAY_SELECT = {
  id: true, clinicId: true, patientId: true, admittedAt: true, status: true,
  bed: { select: { code: true, room: { select: { number: true, name: true, dailyRate: true } } } },
  clinic: { select: { timezone: true } },
} satisfies Prisma.HospitalizationSelect;

const day = (date: Date, timeZone: string) => date.toLocaleDateString('fr-FR', { timeZone, day: '2-digit', month: '2-digit', year: 'numeric' });

/**
 * Billing of hospital stays: each night at the price of the room. An interim
 * invoice goes to the cashier every 7 nights of a long stay (checked every
 * hour), the balance at discharge. A company subscription covers it like any
 * other invoice of its employee.
 */
@Injectable()
export class StayBillingService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(StayBillingService.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(private readonly prisma: PrismaService, private readonly clinicContext: ClinicContextService) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test' || process.env.AULIA_STAY_BILLING === 'off') return;
    const run = () => this.billWeeklyInterims().catch((error) => this.logger.warn(`Factures de séjour : ${(error as Error).message}`));
    setTimeout(run, 90_000).unref?.();
    this.timer = setInterval(run, 60 * 60_000);
    this.timer.unref?.();
  }

  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  private async billed(db: Db | PrismaService, stayId: string) {
    const [sum, last] = await Promise.all([
      db.hospitalizationCharge.aggregate({ where: { hospitalizationId: stayId }, _sum: { nights: true } }),
      db.hospitalizationCharge.findFirst({ where: { hospitalizationId: stayId }, orderBy: { toAt: 'desc' }, select: { toAt: true } }),
    ]);
    return { nights: sum._sum.nights ?? 0, until: last?.toAt ?? null };
  }

  /**
   * Bills the nights not yet invoiced, inside the caller's transaction. Call
   * it at discharge before the bed is released. Returns the charge, or null
   * when nothing is due or the room has no price.
   */
  async billInTx(tx: Db, stayId: string, until: Date, kind: StayChargeKind, actorId: string | null) {
    await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${`stay-billing:${stayId}`}))`);
    const stay = await tx.hospitalization.findUnique({ where: { id: stayId }, select: STAY_SELECT });
    if (!stay) return null;
    const timeZone = stay.clinic.timezone || 'Africa/Lubumbashi';
    const previous = await this.billed(tx, stay.id);
    const rate = stay.bed?.room?.dailyRate === null || stay.bed?.room?.dailyRate === undefined ? null : Number(stay.bed.room.dailyRate);
    const charge = stayCharge({ admittedAt: stay.admittedAt, billedUntil: previous.until, billedNights: previous.nights, until, kind, dailyRate: rate, timeZone });
    if (!charge) return null;
    const room = stay.bed?.room ? `Chambre ${stay.bed.room.name || stay.bed.room.number}${stay.bed.code ? `, lit ${stay.bed.code}` : ''}` : 'Chambre';
    const label = `Hospitalisation — ${room} : ${charge.nights} nuit${charge.nights > 1 ? 's' : ''} du ${day(charge.fromAt, timeZone)} au ${day(charge.toAt, timeZone)}${kind === 'INTERIM' ? ' (facture intermédiaire)' : ''}`;
    const invoice = await tx.invoice.create({
      data: {
        clinicId: stay.clinicId, patientId: stay.patientId, issuedById: actorId, type: 'SERVICE', status: 'PENDING',
        totalAmount: charge.amount, balanceDue: charge.amount, remarks: `Hospitalization:${stay.id} - ${label}`,
      },
      select: { id: true },
    });
    await tx.invoiceLine.create({ data: { invoiceId: invoice.id, label, quantity: charge.nights, unitPrice: charge.dailyRate, totalAmount: charge.amount } });
    const created = await tx.hospitalizationCharge.create({
      data: { clinicId: stay.clinicId, hospitalizationId: stay.id, invoiceId: invoice.id, kind, fromAt: charge.fromAt, toAt: charge.toAt, nights: charge.nights, dailyRate: charge.dailyRate, amount: charge.amount, roomLabel: room },
    });
    await chargeInvoiceToSubscription(tx, stay.patientId, stay.clinicId, invoice.id, label, charge.amount, null);
    return created;
  }

  /** Every hour: an interim invoice for each stay with 7 nights or more not yet invoiced. */
  async billWeeklyInterims(now = new Date()) {
    const stays = await this.prisma.hospitalization.findMany({ where: { status: { in: ['ADMITTED', 'TRANSFERRED'] }, deletedAt: null }, select: { id: true }, take: 2000 });
    let count = 0;
    for (const stay of stays) {
      const charge = await this.prisma.$transaction((tx) => this.billInTx(tx, stay.id, now, 'INTERIM', null));
      if (charge) count += 1;
    }
    if (count) this.logger.log(`${count} facture(s) intermédiaire(s) de séjour envoyée(s) à la caisse.`);
    return count;
  }

  /** Where the stay's billing stands: price, nights, invoices and what is not yet invoiced. */
  async summary(stayId: string, actorInput?: AuthenticatedActor) {
    const actor = await this.clinicContext.requireOperationalActor(actorInput);
    const stay = await this.prisma.hospitalization.findFirst({ where: { id: stayId, clinicId: actor.clinicId, deletedAt: null }, select: { ...STAY_SELECT, dischargedAt: true } });
    if (!stay) throw new NotFoundException('Hospitalisation introuvable.');
    const timeZone = stay.clinic.timezone || 'Africa/Lubumbashi';
    const charges = await this.prisma.hospitalizationCharge.findMany({ where: { hospitalizationId: stay.id }, orderBy: { toAt: 'asc' } });
    const invoices = charges.length ? await this.prisma.invoice.findMany({ where: { id: { in: charges.map((item) => item.invoiceId) }, clinicId: actor.clinicId }, select: { id: true, status: true, balanceDue: true } }) : [];
    const invoiceById = new Map(invoices.map((invoice) => [invoice.id, invoice]));
    const billedNights = charges.reduce((sum, item) => sum + item.nights, 0);
    const rate = stay.bed?.room?.dailyRate === null || stay.bed?.room?.dailyRate === undefined ? null : Number(stay.bed.room.dailyRate);
    const open = ['ADMITTED', 'TRANSFERRED'].includes(stay.status);
    const estimate = open
      ? stayEstimate({ admittedAt: stay.admittedAt, billedUntil: charges.at(-1)?.toAt ?? null, billedNights, until: new Date(), dailyRate: rate, timeZone })
      : { nightsSoFar: billedNights, unbilledNights: 0, unbilledAmount: 0 };
    return {
      room: stay.bed?.room ? { number: stay.bed.room.number, name: stay.bed.room.name, bed: stay.bed.code } : null,
      dailyRate: rate,
      open,
      ...estimate,
      billedNights,
      billedAmount: charges.reduce((sum, item) => sum + Number(item.amount), 0),
      charges: charges.map((item) => ({
        id: item.id, kind: item.kind, fromAt: item.fromAt, toAt: item.toAt, nights: item.nights, dailyRate: Number(item.dailyRate), amount: Number(item.amount), roomLabel: item.roomLabel,
        invoiceStatus: invoiceById.get(item.invoiceId)?.status ?? null, balanceDue: invoiceById.has(item.invoiceId) ? Number(invoiceById.get(item.invoiceId)?.balanceDue) : null,
      })),
    };
  }
}
