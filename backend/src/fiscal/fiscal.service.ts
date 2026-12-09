import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, RoleSlug } from '@prisma/client';
import { AuthenticatedActor, ClinicContextService, OperationalClinicActor } from '../core/clinic-context.service';
import { PrismaService } from '../prisma/prisma.service';
import { BUYER_TYPES, invoiceMention, normalizationHash, NormalizationInput, validateNormalization, validateSettings } from './fiscal-rules';

const DESK: RoleSlug[] = [RoleSlug.CASHIER, RoleSlug.FINANCE, RoleSlug.ADMIN, RoleSlug.SUPER_ADMIN];
const CONFIG: RoleSlug[] = [RoleSlug.FINANCE, RoleSlug.ADMIN, RoleSlug.SUPER_ADMIN];

/**
 * Facture normalisée (DGI). The settings hold the establishment's NIF and its
 * certified device; each invoice gets the elements its device returned,
 * recorded once under the invoice row lock and never rewritten (a database
 * trigger also freezes the invoice amount and forbids its cancellation).
 */
@Injectable()
export class FiscalService {
  constructor(private readonly prisma: PrismaService, private readonly clinicContext: ClinicContextService) {}

  private has(actor: OperationalClinicActor, roles: readonly RoleSlug[]) {
    return roles.some((role) => actor.primaryRole === role || actor.roles.includes(role));
  }
  private async actor(roles: readonly RoleSlug[], input?: AuthenticatedActor) {
    const actor = await this.clinicContext.requireOperationalActor(input);
    if (!this.has(actor, roles)) throw new ForbiddenException('Réservé à la caisse et aux finances.');
    return actor;
  }

  async settings(actorInput?: AuthenticatedActor) {
    const actor = await this.actor(DESK, actorInput);
    const [row, clinic] = await Promise.all([
      this.prisma.fiscalSetting.findUnique({ where: { clinicId: actor.clinicId } }),
      this.prisma.clinic.findUnique({ where: { id: actor.clinicId }, select: { taxNumber: true, rccmNumber: true, legalName: true, name: true } }),
    ]);
    return { enabled: row?.enabled ?? false, nif: row?.nif ?? clinic?.taxNumber ?? null, defNim: row?.defNim ?? null, mode: row?.mode ?? 'MANUEL', rccm: clinic?.rccmNumber ?? null, legalName: clinic?.legalName ?? clinic?.name ?? null, buyerTypes: BUYER_TYPES, updatedAt: row?.updatedAt ?? null };
  }

  async updateSettings(input: { enabled?: unknown; nif?: unknown; defNim?: unknown }, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(CONFIG, actorInput);
    let valid: ReturnType<typeof validateSettings>;
    try { valid = validateSettings(input); } catch (error) { throw new BadRequestException((error as Error).message); }
    const before = await this.prisma.fiscalSetting.findUnique({ where: { clinicId: actor.clinicId } });
    const row = await this.prisma.fiscalSetting.upsert({
      where: { clinicId: actor.clinicId },
      create: { clinicId: actor.clinicId, ...valid, updatedById: actor.id },
      update: { ...valid, updatedById: actor.id },
    });
    await this.prisma.auditTrail.create({ data: { actorId: actor.id, entity: 'FiscalSetting', entityId: row.id, action: before ? 'UPDATE' : 'CREATE', before: before ? { enabled: before.enabled, nif: before.nif, defNim: before.defNim } : undefined, after: valid } });
    return row;
  }

  /** Invoices still to normalise on the device (most recent first). */
  async pending(actorInput?: AuthenticatedActor) {
    const actor = await this.actor(DESK, actorInput);
    const setting = await this.prisma.fiscalSetting.findUnique({ where: { clinicId: actor.clinicId } });
    if (!setting?.enabled) return { enabled: false, invoices: [] };
    const invoices = await this.prisma.invoice.findMany({
      where: { clinicId: actor.clinicId, deletedAt: null, status: { not: 'CANCELLED' }, totalAmount: { gt: 0 }, fiscalNormalization: null, issuedAt: { gte: setting.createdAt } },
      select: { id: true, issuedAt: true, totalAmount: true, status: true, type: true, patient: { select: { id: true, firstName: true, lastName: true } } },
      orderBy: { issuedAt: 'desc' }, take: 200,
    });
    return { enabled: true, invoices };
  }

  async normalize(invoiceId: string, input: NormalizationInput, actorInput?: AuthenticatedActor, now = new Date()) {
    const actor = await this.actor(DESK, actorInput);
    const setting = await this.prisma.fiscalSetting.findUnique({ where: { clinicId: actor.clinicId } });
    if (!setting?.enabled || !setting.defNim) throw new BadRequestException('Facture normalisée non activée : la finance renseigne d’abord le NIF et le dispositif fiscal.');
    return this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`SELECT "id" FROM "Invoice" WHERE "id" = ${invoiceId} AND "clinicId" = ${actor.clinicId} FOR UPDATE`);
      if (!locked.length) throw new NotFoundException('Facture introuvable.');
      const invoice = await tx.invoice.findFirst({ where: { id: invoiceId, clinicId: actor.clinicId, deletedAt: null }, select: { id: true, status: true, totalAmount: true, issuedAt: true, fiscalNormalization: { select: { id: true } } } });
      if (!invoice) throw new NotFoundException('Facture introuvable.');
      if (invoice.fiscalNormalization) throw new ConflictException('Facture déjà normalisée.');
      if (invoice.status === 'CANCELLED' || Number(invoice.totalAmount) <= 0) throw new BadRequestException('Une facture annulée ou nulle ne se normalise pas.');
      let valid: ReturnType<typeof validateNormalization>;
      try { valid = validateNormalization(input, invoice.issuedAt, now); } catch (error) { throw new BadRequestException((error as Error).message); }
      const totalAmount = invoice.totalAmount.toFixed(2);
      const row = await tx.fiscalNormalization.create({
        data: {
          clinicId: actor.clinicId, invoiceId: invoice.id, ...valid, totalAmount, defNim: setting.defNim!, recordedById: actor.id,
          contentHash: normalizationHash({ invoiceId: invoice.id, totalAmount, defCode: valid.defCode, defCounters: valid.defCounters, defNim: setting.defNim!, defDateTime: valid.defDateTime.toISOString(), buyerNif: valid.buyerNif }),
        },
      });
      await tx.auditTrail.create({ data: { actorId: actor.id, entity: 'FiscalNormalization', entityId: row.id, action: 'CREATE', after: { invoiceId: invoice.id, defCode: valid.defCode, totalAmount } } });
      return row;
    });
  }

  /** What to print on an invoice: the legal mention and, when normalised, the device elements. */
  async forInvoice(invoiceId: string, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(DESK, actorInput);
    const invoice = await this.prisma.invoice.findFirst({ where: { id: invoiceId, clinicId: actor.clinicId }, select: { id: true, patientId: true, fiscalNormalization: true } });
    if (!invoice) throw new NotFoundException('Facture introuvable.');
    const setting = await this.prisma.fiscalSetting.findUnique({ where: { clinicId: actor.clinicId } });
    const enabled = Boolean(setting?.enabled);
    const row = invoice.fiscalNormalization;
    return {
      enabled, nif: setting?.nif ?? null, mention: invoiceMention(enabled || Boolean(row), Boolean(row)),
      normalization: row && { defCode: row.defCode, defCounters: row.defCounters, defNim: row.defNim, defDateTime: row.defDateTime, qrPayload: row.qrPayload, buyerType: row.buyerType, buyerName: row.buyerName, buyerNif: row.buyerNif, totalAmount: row.totalAmount },
    };
  }
}
