import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { Prisma, RoleSlug } from '@prisma/client';
import { AuthenticatedActor, ClinicContextService, OperationalClinicActor } from '../core/clinic-context.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PharmacyService } from '../pharmacy/pharmacy.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  ACTIONS_TAKEN, allocateReturn, CAUSALITY, CHALLENGE, isReturnCondition, OUTCOMES, replenishment, RETURN_CONDITIONS, servedStatus,
  SERIOUSNESS, transmitDeadline, validateRequisitionLines, yearNumber,
} from './pharmacy-flow-rules';

type Tx = Prisma.TransactionClient;
const PHARMACY: RoleSlug[] = [RoleSlug.PHARMACIST];
const WARD: RoleSlug[] = [RoleSlug.NURSE, RoleSlug.MIDWIFE, RoleSlug.PHYSICIAN, RoleSlug.SURGEON, RoleSlug.ANESTHESIOLOGIST, RoleSlug.DIALYSIS_STAFF];
const PV_DECLARERS: RoleSlug[] = [...WARD, RoleSlug.PHARMACIST, RoleSlug.MEDICAL_DIRECTOR];
const PV_ASSESSORS: RoleSlug[] = [RoleSlug.PHARMACIST, RoleSlug.MEDICAL_DIRECTOR];
const OVERSIGHT: RoleSlug[] = [RoleSlug.PHARMACIST, RoleSlug.MEDICAL_DIRECTOR, RoleSlug.ADMIN, RoleSlug.SUPER_ADMIN];
const text = (value: unknown, max = 2000) => (typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null);
const startOfUtcDay = (date = new Date()) => { const day = new Date(date); day.setUTCHours(0, 0, 0, 0); return day; };

/**
 * The pharmacy beyond the counter: each care unit's cabinet (agreed level,
 * requisitions served from FEFO lots, use for patients), medicines brought
 * back (restocked or destroyed, with a refund request when the patient had
 * paid), and pharmacovigilance reports assessed by the pharmacist.
 */
@Injectable()
export class PharmacyFlowsService {
  private readonly logger = new Logger(PharmacyFlowsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly clinicContext: ClinicContextService,
    private readonly pharmacy: PharmacyService,
    @Optional() private readonly notifications?: NotificationsService,
  ) {}

  private has(actor: OperationalClinicActor, roles: readonly RoleSlug[]) {
    return roles.some((role) => actor.primaryRole === role || actor.roles.includes(role));
  }
  private async actor(roles: readonly RoleSlug[], message: string, input?: AuthenticatedActor) {
    const actor = await this.clinicContext.requireOperationalActor(input);
    if (!this.has(actor, roles)) throw new ForbiddenException(message);
    return actor;
  }
  private async unit(serviceUnitId: string, clinicId: string) {
    const unit = await this.prisma.serviceUnit.findFirst({ where: { id: serviceUnitId, clinicId, active: true, deletedAt: null }, select: { id: true, name: true } });
    if (!unit) throw new NotFoundException('Unité de soins introuvable.');
    return unit;
  }
  private async next(model: 'wardRequisition' | 'medicationReturn' | 'pharmacovigilanceReport', clinicId: string, prefix: string) {
    const year = new Date().getFullYear();
    const start = `${prefix}-${year}-`;
    const delegate = this.prisma[model] as unknown as { findFirst: (args: unknown) => Promise<{ number: string } | null> };
    const last = await delegate.findFirst({ where: { clinicId, number: { startsWith: start } }, orderBy: { number: 'desc' }, select: { number: true } });
    const base = last ? Number(last.number.slice(start.length)) : 0;
    return (attempt: number) => yearNumber(prefix, year, base + 1 + attempt);
  }
  private async numbered<T>(model: 'wardRequisition' | 'medicationReturn' | 'pharmacovigilanceReport', clinicId: string, prefix: string, create: (number: string) => Promise<T>) {
    const number = await this.next(model, clinicId, prefix);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try { return await create(number(attempt)); } catch (error) {
        if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) throw error;
      }
    }
    throw new ConflictException('Numérotation simultanée : réessayez.');
  }

  reference() {
    return { returnConditions: RETURN_CONDITIONS, seriousness: SERIOUSNESS, outcomes: OUTCOMES, actionsTaken: ACTIONS_TAKEN, causality: CAUSALITY, challenge: CHALLENGE };
  }

  // ---------------- Ward cabinets ----------------

  /** A unit's cabinet: quantity per medication and lot, agreed level and what to reorder. */
  /** Care units (service units) that can hold a ward cabinet. */
  async units(actorInput?: AuthenticatedActor) {
    const actor = await this.actor([...WARD, ...OVERSIGHT], 'Réservé aux soignants et à la pharmacie.', actorInput);
    return this.prisma.serviceUnit.findMany({ where: { clinicId: actor.clinicId, active: true, deletedAt: null }, select: { id: true, name: true }, orderBy: { name: 'asc' } });
  }

  async medications(search: string | undefined, actorInput?: AuthenticatedActor) {
    await this.actor(PV_DECLARERS, 'Réservé aux professionnels de santé.', actorInput);
    const q = search?.trim();
    return this.prisma.medication.findMany({
      where: { deletedAt: null, ...(q ? { name: { contains: q, mode: 'insensitive' } } : {}) },
      select: { id: true, name: true, strength: true, unit: true }, orderBy: { name: 'asc' }, take: 40,
    });
  }

  async wardStock(serviceUnitId: string, actorInput?: AuthenticatedActor) {
    const actor = await this.actor([...WARD, ...OVERSIGHT], 'Armoire de service réservée aux soignants et à la pharmacie.', actorInput);
    await this.unit(serviceUnitId, actor.clinicId);
    const [stock, levels] = await Promise.all([
      this.prisma.wardStock.findMany({ where: { clinicId: actor.clinicId, serviceUnitId, quantity: { gt: 0 } } }),
      this.prisma.wardStockLevel.findMany({ where: { clinicId: actor.clinicId, serviceUnitId } }),
    ]);
    const lots = await this.prisma.stockLot.findMany({ where: { id: { in: stock.map((row) => row.lotId) } }, select: { id: true, batchNumber: true, expiryDate: true } });
    const medicationIds = [...new Set([...stock.map((row) => row.medicationId), ...levels.map((row) => row.medicationId)])];
    const medications = await this.prisma.medication.findMany({ where: { id: { in: medicationIds } }, select: { id: true, name: true, strength: true, unit: true } });
    const lotById = new Map(lots.map((lot) => [lot.id, lot]));
    const today = startOfUtcDay();
    return medications.map((medication) => {
      const rows = stock.filter((row) => row.medicationId === medication.id).map((row) => ({ lotId: row.lotId, quantity: row.quantity, batchNumber: lotById.get(row.lotId)?.batchNumber ?? null, expiryDate: lotById.get(row.lotId)?.expiryDate ?? null }));
      const usable = rows.filter((row) => !row.expiryDate || row.expiryDate >= today).reduce((sum, row) => sum + row.quantity, 0);
      const expired = rows.filter((row) => row.expiryDate && row.expiryDate < today).reduce((sum, row) => sum + row.quantity, 0);
      const dotation = levels.find((level) => level.medicationId === medication.id)?.dotation ?? null;
      return { medication, lots: rows, usable, expired, dotation, toOrder: dotation === null ? null : replenishment(dotation, usable) };
    }).sort((a, b) => a.medication.name.localeCompare(b.medication.name));
  }

  async setDotation(input: { serviceUnitId?: string; medicationId?: string; dotation?: number }, actorInput?: AuthenticatedActor) {
    const actor = await this.actor([...PHARMACY, RoleSlug.MEDICAL_DIRECTOR, RoleSlug.ADMIN], 'La dotation d’un service est fixée par la pharmacie ou la direction.', actorInput);
    const unit = await this.unit(String(input.serviceUnitId ?? ''), actor.clinicId);
    const dotation = Number(input.dotation);
    if (!Number.isSafeInteger(dotation) || dotation < 0 || dotation > 100_000) throw new BadRequestException('Dotation : nombre entier positif.');
    const medication = await this.prisma.medication.findFirst({ where: { id: String(input.medicationId ?? ''), deletedAt: null }, select: { id: true } });
    if (!medication) throw new NotFoundException('Médicament introuvable.');
    const row = await this.prisma.wardStockLevel.upsert({
      where: { serviceUnitId_medicationId: { serviceUnitId: unit.id, medicationId: medication.id } },
      create: { clinicId: actor.clinicId, serviceUnitId: unit.id, medicationId: medication.id, dotation, updatedById: actor.id },
      update: { dotation, updatedById: actor.id },
    });
    await this.prisma.auditTrail.create({ data: { actorId: actor.id, entity: 'WardStockLevel', entityId: row.id, action: 'UPDATE', after: { serviceUnitId: unit.id, medicationId: medication.id, dotation } } });
    return row;
  }

  async requestRequisition(input: { serviceUnitId?: string; lines?: unknown; note?: string }, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(WARD, 'Les demandes à la pharmacie viennent des soignants du service.', actorInput);
    const unit = await this.unit(String(input.serviceUnitId ?? ''), actor.clinicId);
    let lines: ReturnType<typeof validateRequisitionLines>;
    try { lines = validateRequisitionLines(input.lines); } catch (error) { throw new BadRequestException((error as Error).message); }
    const known = await this.prisma.medication.count({ where: { id: { in: lines.map((line) => line.medicationId) }, deletedAt: null } });
    if (known !== lines.length) throw new BadRequestException('Médicament inconnu dans la demande.');
    return this.numbered('wardRequisition', actor.clinicId, 'DS', (number) => this.prisma.wardRequisition.create({
      data: {
        clinicId: actor.clinicId, number, serviceUnitId: unit.id, note: text(input.note, 1000), requestedById: actor.id,
        lines: { create: lines.map((line) => ({ clinicId: actor.clinicId, medicationId: line.medicationId, requested: line.quantity })) },
      },
      include: { lines: true },
    }));
  }

  async requisitions(query: { status?: string; serviceUnitId?: string }, actorInput?: AuthenticatedActor) {
    const actor = await this.actor([...WARD, ...OVERSIGHT], 'Réservé aux soignants et à la pharmacie.', actorInput);
    const rows = await this.prisma.wardRequisition.findMany({
      where: { clinicId: actor.clinicId, ...(query.status ? { status: query.status } : {}), ...(query.serviceUnitId ? { serviceUnitId: query.serviceUnitId } : {}) },
      include: { lines: true }, orderBy: { requestedAt: 'desc' }, take: 100,
    });
    const [units, medications] = await Promise.all([
      this.prisma.serviceUnit.findMany({ where: { id: { in: [...new Set(rows.map((row) => row.serviceUnitId))] } }, select: { id: true, name: true } }),
      this.prisma.medication.findMany({ where: { id: { in: [...new Set(rows.flatMap((row) => row.lines.map((line) => line.medicationId)))] } }, select: { id: true, name: true, strength: true } }),
    ]);
    const unitName = new Map(units.map((unit) => [unit.id, unit.name]));
    const medication = new Map(medications.map((row) => [row.id, row]));
    return rows.map((row) => ({ ...row, unitName: unitName.get(row.serviceUnitId) ?? '—', lines: row.lines.map((line) => ({ ...line, medication: medication.get(line.medicationId) ?? null })) }));
  }

  /** The pharmacist serves a requisition from FEFO lots; the quantities move into the unit's cabinet. */
  async serveRequisition(id: string, input: { lines?: Array<{ lineId?: string; served?: number; refusalReason?: string }> }, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(PHARMACY, 'Seul le pharmacien sert les demandes des services.', actorInput);
    const decisions = new Map((Array.isArray(input.lines) ? input.lines : []).map((line) => [String(line.lineId ?? ''), line]));
    return this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`SELECT "id" FROM "WardRequisition" WHERE "id" = ${id} AND "clinicId" = ${actor.clinicId} FOR UPDATE`);
      if (!locked.length) throw new NotFoundException('Demande introuvable.');
      const requisition = await tx.wardRequisition.findFirst({ where: { id, clinicId: actor.clinicId }, include: { lines: true } });
      if (!requisition) throw new NotFoundException('Demande introuvable.');
      if (requisition.status !== 'DEMANDEE') throw new ConflictException('Cette demande a déjà été traitée.');
      const outcome: Array<{ requested: number; served: number }> = [];
      // Stable lock order across every stock path (by medication).
      for (const line of [...requisition.lines].sort((a, b) => a.medicationId.localeCompare(b.medicationId))) {
        const decision = decisions.get(line.id);
        const served = decision?.served === undefined ? line.requested : Number(decision.served);
        if (!Number.isSafeInteger(served) || served < 0 || served > line.requested) throw new BadRequestException('Quantité servie entre 0 et la quantité demandée.');
        const refusalReason = text(decision?.refusalReason, 300);
        if (served < line.requested && !refusalReason) throw new BadRequestException('Indiquez pourquoi une ligne n’est pas servie en totalité (rupture, quantité excessive…).');
        if (served > 0) {
          const movements = await this.pharmacy.consumeMedication(tx, line.medicationId, served, actor.clinicId, actor.id, `Dotation ${requisition.number}`);
          for (const movement of movements) {
            await tx.wardStock.upsert({
              where: { serviceUnitId_lotId: { serviceUnitId: requisition.serviceUnitId, lotId: movement.lotId! } },
              create: { clinicId: actor.clinicId, serviceUnitId: requisition.serviceUnitId, medicationId: line.medicationId, lotId: movement.lotId!, quantity: movement.quantity },
              update: { quantity: { increment: movement.quantity } },
            });
            await tx.wardStockMovement.create({ data: { clinicId: actor.clinicId, serviceUnitId: requisition.serviceUnitId, medicationId: line.medicationId, lotId: movement.lotId!, type: 'ENTREE_DOTATION', quantity: movement.quantity, requisitionId: requisition.id, actorId: actor.id } });
          }
        }
        await tx.wardRequisitionLine.update({ where: { id: line.id }, data: { served, refusalReason } });
        outcome.push({ requested: line.requested, served });
      }
      const status = servedStatus(outcome);
      await tx.wardRequisition.update({ where: { id }, data: { status, servedById: actor.id, servedAt: new Date() } });
      await tx.auditTrail.create({ data: { actorId: actor.id, entity: 'WardRequisition', entityId: id, action: 'UPDATE', after: { status, lines: outcome } } });
      return { id, status };
    });
  }

  /** The unit acknowledges what it physically received (and notes any discrepancy). */
  async receiveRequisition(id: string, note: string | undefined, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(WARD, 'La réception est attestée par un soignant du service.', actorInput);
    const updated = await this.prisma.wardRequisition.updateMany({
      where: { id, clinicId: actor.clinicId, status: { in: ['SERVIE', 'PARTIELLE'] } },
      data: { status: 'RECUE', receivedById: actor.id, receivedAt: new Date(), receptionNote: text(note, 1000) },
    });
    if (updated.count !== 1) throw new ConflictException('Demande introuvable ou pas encore servie.');
    return { id, status: 'RECUE' };
  }

  /** A carer takes a medicine from the unit's cabinet (FEFO), for a patient when there is one. */
  async consume(input: { serviceUnitId?: string; medicationId?: string; quantity?: number; patientId?: string; note?: string }, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(WARD, 'Prélèvement dans l’armoire réservé aux soignants.', actorInput);
    const unit = await this.unit(String(input.serviceUnitId ?? ''), actor.clinicId);
    const medicationId = String(input.medicationId ?? '');
    const quantity = Number(input.quantity);
    if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 1000) throw new BadRequestException('Quantité entière positive.');
    const patientId = text(input.patientId, 64);
    if (patientId && !(await this.prisma.patient.findFirst({ where: { id: patientId, clinicId: actor.clinicId }, select: { id: true } }))) throw new NotFoundException('Patient introuvable.');
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${`ward-stock:${unit.id}:${medicationId}`}))`);
      const rows = await tx.wardStock.findMany({ where: { clinicId: actor.clinicId, serviceUnitId: unit.id, medicationId, quantity: { gt: 0 } } });
      const lots = await tx.stockLot.findMany({ where: { id: { in: rows.map((row) => row.lotId) } }, select: { id: true, expiryDate: true, receivedAt: true } });
      const lotById = new Map(lots.map((lot) => [lot.id, lot]));
      const today = startOfUtcDay();
      const usable = rows
        .filter((row) => { const expiry = lotById.get(row.lotId)?.expiryDate; return expiry && expiry >= today; })
        .sort((a, b) => (lotById.get(a.lotId)!.expiryDate!.getTime() - lotById.get(b.lotId)!.expiryDate!.getTime()));
      if (usable.reduce((sum, row) => sum + row.quantity, 0) < quantity) throw new BadRequestException('Quantité insuffisante (non périmée) dans l’armoire du service : faites une demande à la pharmacie.');
      let remaining = quantity;
      const taken: Array<{ lotId: string; quantity: number }> = [];
      for (const row of usable) {
        if (remaining <= 0) break;
        const take = Math.min(row.quantity, remaining);
        const updated = await tx.wardStock.updateMany({ where: { id: row.id, quantity: { gte: take } }, data: { quantity: { decrement: take } } });
        if (updated.count !== 1) throw new ConflictException('L’armoire a changé pendant le prélèvement : réessayez.');
        await tx.wardStockMovement.create({ data: { clinicId: actor.clinicId, serviceUnitId: unit.id, medicationId, lotId: row.lotId, type: 'CONSOMMATION', quantity: take, patientId, actorId: actor.id, note: text(input.note, 500) } });
        taken.push({ lotId: row.lotId, quantity: take });
        remaining -= take;
      }
      return { taken };
    });
  }

  // ---------------- Returns ----------------

  /** Unused medicines of a patient's dispense brought back to the pharmacy. */
  async returnFromDispense(input: { dispenseId?: string; lines?: Array<{ medicationId?: string; quantity?: number; condition?: string }>; refund?: boolean; broughtBy?: string; note?: string }, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(PHARMACY, 'Les retours sont réceptionnés par le pharmacien.', actorInput);
    const rawLines = Array.isArray(input.lines) ? input.lines : [];
    if (!rawLines.length) throw new BadRequestException('Indiquez les médicaments rapportés.');
    const dispense = await this.prisma.pharmacyDispense.findFirst({ where: { id: String(input.dispenseId ?? ''), clinicId: actor.clinicId, deletedAt: null }, select: { id: true, prescriptionId: true, status: true, prescription: { select: { patientId: true } } } });
    if (!dispense) throw new NotFoundException('Délivrance introuvable.');
    return this.prisma.$transaction(async (tx) => {
      // Same serialization point as dispensing and cancelling this prescription.
      await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "Prescription" WHERE "id" = ${dispense.prescriptionId} AND "clinicId" = ${actor.clinicId} FOR UPDATE`);
      const current = await tx.pharmacyDispense.findFirst({ where: { id: dispense.id, clinicId: actor.clinicId }, select: { status: true } });
      if (current?.status !== 'DISPENSED') throw new ConflictException('Seule une délivrance effective peut faire l’objet d’un retour.');
      const [outs, dispenseLines, previous] = await Promise.all([
        tx.stockTransaction.findMany({ where: { pharmacyDispenseId: dispense.id, clinicId: actor.clinicId, type: 'OUT' }, orderBy: { createdAt: 'desc' } }),
        tx.pharmacyDispenseLine.findMany({ where: { pharmacyDispenseId: dispense.id, deletedAt: null } }),
        tx.medicationReturnLine.findMany({ where: { clinicId: actor.clinicId, medicationReturn: { dispenseId: dispense.id } } }),
      ]);
      const today = startOfUtcDay();
      const created: Array<{ medicationId: string; lotId: string; quantity: number; condition: string; unitPrice: number }> = [];
      for (const line of rawLines) {
        const medicationId = String(line.medicationId ?? '');
        const quantity = Number(line.quantity);
        if (!isReturnCondition(line.condition)) throw new BadRequestException('État du retour : réintégrable ou à détruire.');
        if (!Number.isSafeInteger(quantity) || quantity < 1) throw new BadRequestException('Quantité retournée : entier positif.');
        const lots = outs.filter((out) => out.medicationId === medicationId && out.lotId).map((out) => ({
          lotId: out.lotId!,
          outstanding: out.quantity - previous.filter((row) => row.lotId === out.lotId && row.medicationId === medicationId).reduce((sum, row) => sum + row.quantity, 0)
            - created.filter((row) => row.lotId === out.lotId && row.medicationId === medicationId).reduce((sum, row) => sum + row.quantity, 0),
        }));
        if (!lots.length) throw new BadRequestException('Ce médicament ne fait pas partie de la délivrance.');
        let allocation: Array<{ lotId: string; quantity: number }>;
        try { allocation = allocateReturn(quantity, lots); } catch (error) { throw new BadRequestException((error as Error).message); }
        const unitPrice = Number(dispenseLines.find((row) => row.medicationId === medicationId)?.unitPrice ?? 0);
        for (const part of allocation) {
          if (line.condition === 'REINTEGRABLE') {
            const lot = await tx.stockLot.findFirst({ where: { id: part.lotId, clinicId: actor.clinicId }, select: { expiryDate: true } });
            if (!lot?.expiryDate || lot.expiryDate < today) throw new BadRequestException('Lot périmé ou sans date : le retour est à détruire, pas à réintégrer.');
          }
          created.push({ medicationId, lotId: part.lotId, quantity: part.quantity, condition: line.condition, unitPrice });
        }
      }
      return this.recordReturn(tx, actor, {
        source: 'DISPENSATION', dispenseId: dispense.id, prescriptionId: dispense.prescriptionId, patientId: dispense.prescription.patientId,
        broughtBy: text(input.broughtBy, 160), note: text(input.note, 1000), refund: input.refund === true, lines: created,
      });
    });
  }

  /** Surplus, expired or damaged medicines of a unit's cabinet sent back to the pharmacy. */
  async returnFromWard(input: { serviceUnitId?: string; lines?: Array<{ lotId?: string; quantity?: number; condition?: string }>; broughtBy?: string; note?: string }, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(PHARMACY, 'Les retours sont réceptionnés par le pharmacien.', actorInput);
    const unit = await this.unit(String(input.serviceUnitId ?? ''), actor.clinicId);
    const rawLines = Array.isArray(input.lines) ? input.lines : [];
    if (!rawLines.length) throw new BadRequestException('Indiquez les médicaments rapportés.');
    return this.prisma.$transaction(async (tx) => {
      const today = startOfUtcDay();
      const created: Array<{ medicationId: string; lotId: string; quantity: number; condition: string; unitPrice: number }> = [];
      for (const line of rawLines) {
        const quantity = Number(line.quantity);
        if (!isReturnCondition(line.condition)) throw new BadRequestException('État du retour : réintégrable ou à détruire.');
        if (!Number.isSafeInteger(quantity) || quantity < 1) throw new BadRequestException('Quantité retournée : entier positif.');
        const row = await tx.wardStock.findFirst({ where: { clinicId: actor.clinicId, serviceUnitId: unit.id, lotId: String(line.lotId ?? '') } });
        if (!row) throw new NotFoundException('Ce lot n’est pas dans l’armoire du service.');
        await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${`ward-stock:${unit.id}:${row.medicationId}`}))`);
        const taken = await tx.wardStock.updateMany({ where: { id: row.id, quantity: { gte: quantity } }, data: { quantity: { decrement: quantity } } });
        if (taken.count !== 1) throw new BadRequestException('Quantité supérieure à celle de l’armoire.');
        if (line.condition === 'REINTEGRABLE') {
          const lot = await tx.stockLot.findFirst({ where: { id: row.lotId, clinicId: actor.clinicId }, select: { expiryDate: true } });
          if (!lot?.expiryDate || lot.expiryDate < today) throw new BadRequestException('Lot périmé : le retour est à détruire.');
        }
        created.push({ medicationId: row.medicationId, lotId: row.lotId, quantity, condition: line.condition, unitPrice: 0 });
      }
      const result = await this.recordReturn(tx, actor, { source: 'SERVICE', serviceUnitId: unit.id, broughtBy: text(input.broughtBy, 160), note: text(input.note, 1000), refund: false, lines: created });
      for (const line of created) {
        await tx.wardStockMovement.create({ data: { clinicId: actor.clinicId, serviceUnitId: unit.id, medicationId: line.medicationId, lotId: line.lotId, type: line.condition === 'REINTEGRABLE' ? 'RETOUR_PHARMACIE' : 'DESTRUCTION', quantity: line.quantity, returnId: result.id, actorId: actor.id } });
      }
      return result;
    });
  }

  private async recordReturn(tx: Tx, actor: OperationalClinicActor, input: {
    source: string; dispenseId?: string; prescriptionId?: string; serviceUnitId?: string; patientId?: string; broughtBy: string | null; note: string | null; refund: boolean;
    lines: Array<{ medicationId: string; lotId: string; quantity: number; condition: string; unitPrice: number }>;
  }) {
    const year = new Date().getFullYear();
    const start = `RET-${year}-`;
    // Numbering inside the stock transaction: serialized so a retry never re-issues stock.
    await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${`medication-return-number:${actor.clinicId}`}))`);
    const last = await tx.medicationReturn.findFirst({ where: { clinicId: actor.clinicId, number: { startsWith: start } }, orderBy: { number: 'desc' }, select: { number: true } });
    const number = yearNumber('RET', year, (last ? Number(last.number.slice(start.length)) : 0) + 1);
    // Only restocked medicines are credited: a destroyed return was used up or spoiled.
    const credit = input.refund ? input.lines.filter((line) => line.condition === 'REINTEGRABLE').reduce((sum, line) => sum + line.quantity * line.unitPrice, 0) : 0;
    const row = await tx.medicationReturn.create({
      data: {
        clinicId: actor.clinicId, number, source: input.source, dispenseId: input.dispenseId ?? null, prescriptionId: input.prescriptionId ?? null, serviceUnitId: input.serviceUnitId ?? null,
        patientId: input.patientId ?? null, broughtBy: input.broughtBy, receivedById: actor.id, note: input.note, creditAmount: credit,
        lines: { create: input.lines.map((line) => ({ clinicId: actor.clinicId, medicationId: line.medicationId, lotId: line.lotId, quantity: line.quantity, condition: line.condition, unitPrice: line.unitPrice })) },
      },
    });
    for (const line of input.lines.filter((item) => item.condition === 'REINTEGRABLE')) {
      const restored = await tx.stockLot.updateMany({ where: { id: line.lotId, clinicId: actor.clinicId, medicationId: line.medicationId }, data: { quantity: { increment: line.quantity } } });
      if (restored.count !== 1) throw new ConflictException('Lot de stock introuvable pour la réintégration.');
      await tx.stockTransaction.create({ data: { medicationId: line.medicationId, lotId: line.lotId, type: 'IN', quantity: line.quantity, reference: `Retour ${number}`, performedById: actor.id, clinicId: actor.clinicId, pharmacyDispenseId: input.dispenseId ?? null } });
    }
    let refundRequestId: string | null = null;
    if (credit > 0 && input.prescriptionId) {
      const invoice = await tx.invoice.findFirst({ where: { clinicId: actor.clinicId, prescriptionId: input.prescriptionId, status: { in: ['PAID', 'COVERED', 'PARTIALLY_PAID'] }, deletedAt: null }, select: { id: true, status: true } });
      if (!invoice) throw new BadRequestException('Aucune facture payée pour cette ordonnance : pas de remboursement possible.');
      const refund = await tx.refundRequest.create({ data: { clinicId: actor.clinicId, invoiceId: invoice.id, amount: credit, reason: `Retour de médicaments non utilisés ${number}${invoice.status === 'COVERED' ? ' (facture prise en charge : avoir au tiers payant)' : ''}`, requestedById: actor.id } });
      refundRequestId = refund.id;
      await tx.medicationReturn.update({ where: { id: row.id }, data: { refundRequestId } });
    }
    await tx.auditTrail.create({ data: { actorId: actor.id, entity: 'MedicationReturn', entityId: row.id, action: 'CREATE', after: { number, source: input.source, credit, refundRequestId, lines: input.lines.length } } });
    return { id: row.id, number, creditAmount: credit, refundRequestId };
  }

  async returns(actorInput?: AuthenticatedActor) {
    const actor = await this.actor(OVERSIGHT, 'Réservé à la pharmacie et à la direction.', actorInput);
    return this.prisma.medicationReturn.findMany({ where: { clinicId: actor.clinicId }, include: { lines: true }, orderBy: { receivedAt: 'desc' }, take: 100 });
  }

  /** Recent effective dispenses with what can still be brought back, for the return screen. */
  async returnableDispenses(search: string | undefined, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(PHARMACY, 'Réservé à la pharmacie.', actorInput);
    const q = search?.trim();
    const rows = await this.prisma.pharmacyDispense.findMany({
      where: { clinicId: actor.clinicId, status: 'DISPENSED', deletedAt: null, dispensedAt: { gte: new Date(Date.now() - 90 * 86_400_000) },
        ...(q ? { prescription: { patient: { OR: [{ lastName: { contains: q, mode: 'insensitive' } }, { firstName: { contains: q, mode: 'insensitive' } }] } } } : {}) },
      include: { prescription: { select: { patient: { select: { id: true, firstName: true, lastName: true } } } }, lines: { include: { medication: { select: { id: true, name: true, strength: true } } } } },
      orderBy: { dispensedAt: 'desc' }, take: 30,
    });
    const returned = await this.prisma.medicationReturnLine.findMany({ where: { clinicId: actor.clinicId, medicationReturn: { dispenseId: { in: rows.map((row) => row.id) } } }, select: { medicationId: true, quantity: true, medicationReturn: { select: { dispenseId: true } } } });
    return rows.map((row) => ({
      id: row.id, dispensedAt: row.dispensedAt, patient: row.prescription.patient,
      lines: row.lines.map((line) => ({ medication: line.medication, dispensed: line.quantity, unitPrice: line.unitPrice,
        returned: returned.filter((item) => item.medicationReturn.dispenseId === row.id && item.medicationId === line.medicationId).reduce((sum, item) => sum + item.quantity, 0) })),
    }));
  }

  // ---------------- Pharmacovigilance ----------------

  async declareReaction(input: {
    patientId?: string; suspectedDrug?: string; medicationId?: string; lotNumber?: string; indication?: string; drugStartedAt?: string; reaction?: string; onsetAt?: string;
    seriousness?: unknown; outcome?: string; actionTaken?: string; dechallenge?: string; rechallenge?: string; otherDrugs?: string;
  }, actorInput?: AuthenticatedActor, now = new Date()) {
    const actor = await this.actor(PV_DECLARERS, 'Déclaration réservée aux professionnels de santé.', actorInput);
    const patient = await this.prisma.patient.findFirst({ where: { id: String(input.patientId ?? ''), clinicId: actor.clinicId }, select: { id: true } });
    if (!patient) throw new NotFoundException('Patient introuvable.');
    const medication = input.medicationId ? await this.prisma.medication.findFirst({ where: { id: input.medicationId, deletedAt: null }, select: { id: true, name: true, strength: true } }) : null;
    const suspectedDrug = text(input.suspectedDrug, 200) ?? (medication ? `${medication.name}${medication.strength ? ` ${medication.strength}` : ''}` : null);
    if (!suspectedDrug) throw new BadRequestException('Médicament suspecté requis.');
    const reaction = text(input.reaction, 4000);
    if (!reaction || reaction.length < 10) throw new BadRequestException('Décrivez l’effet indésirable (signes, intensité, chronologie).');
    const onsetAt = new Date(String(input.onsetAt ?? ''));
    if (Number.isNaN(onsetAt.getTime()) || onsetAt > now) throw new BadRequestException('Date de survenue invalide.');
    const drugStartedAt = input.drugStartedAt ? new Date(input.drugStartedAt) : null;
    if (drugStartedAt && (Number.isNaN(drugStartedAt.getTime()) || drugStartedAt > onsetAt)) throw new BadRequestException('Le traitement commence avant la survenue de l’effet.');
    const seriousness = Array.isArray(input.seriousness) ? [...new Set(input.seriousness.map(String))] : [];
    if (seriousness.some((item) => !(item in SERIOUSNESS))) throw new BadRequestException('Critère de gravité inconnu.');
    if (!input.outcome || !(input.outcome in OUTCOMES)) throw new BadRequestException('Évolution requise.');
    if (!input.actionTaken || !(input.actionTaken in ACTIONS_TAKEN)) throw new BadRequestException('Mesure prise sur le médicament requise.');
    if (input.outcome === 'DECES' && !seriousness.includes('DECES')) seriousness.push('DECES');
    const challenge = (value?: string) => (value && value in CHALLENGE ? value : null);
    const row = await this.numbered('pharmacovigilanceReport', actor.clinicId, 'PV', (number) => this.prisma.pharmacovigilanceReport.create({
      data: {
        clinicId: actor.clinicId, number, patientId: patient.id, suspectedDrug, medicationId: medication?.id ?? null, lotNumber: text(input.lotNumber, 80), indication: text(input.indication, 500),
        drugStartedAt, reaction, onsetAt, seriousness, outcome: input.outcome!, actionTaken: input.actionTaken!, dechallenge: challenge(input.dechallenge), rechallenge: challenge(input.rechallenge),
        otherDrugs: text(input.otherDrugs, 1000), reporterId: actor.id, reporterRole: String(actor.primaryRole), reportedAt: now, transmitBy: transmitDeadline(seriousness, now),
      },
    }));
    await this.prisma.auditTrail.create({ data: { actorId: actor.id, entity: 'PharmacovigilanceReport', entityId: row.id, action: 'CREATE', after: { number: row.number, serious: seriousness.length > 0 } } });
    if (seriousness.length && this.notifications) {
      const pharmacists = await this.prisma.user.findMany({ where: { clinicId: actor.clinicId, primaryRole: RoleSlug.PHARMACIST, status: 'ACTIVE', deletedAt: null }, select: { id: true } });
      for (const pharmacist of pharmacists) {
        await this.notifications.createAndEmit({ recipientId: pharmacist.id, type: 'ALERT', priority: 'HIGH', title: `Pharmacovigilance : effet grave ${row.number}`, message: `${suspectedDrug} — à évaluer et transmettre avant le ${row.transmitBy?.toLocaleDateString('fr-FR')}.`, relatedEntity: 'pharmacovigilance', relatedId: row.id })
          .catch((error: unknown) => this.logger.warn(`Notification pharmacovigilance : ${(error as Error).message}`));
      }
    }
    return row;
  }

  async reactions(actorInput?: AuthenticatedActor, now = new Date()) {
    const actor = await this.actor(PV_DECLARERS, 'Réservé aux professionnels de santé.', actorInput);
    const all = this.has(actor, OVERSIGHT);
    const rows = await this.prisma.pharmacovigilanceReport.findMany({
      where: { clinicId: actor.clinicId, ...(all ? {} : { reporterId: actor.id }) },
      include: { patient: { select: { id: true, firstName: true, lastName: true } } }, orderBy: { reportedAt: 'desc' }, take: 200,
    });
    return rows.map((row) => ({ ...row, late: Boolean(row.transmitBy && !row.transmittedAt && row.transmitBy < now) }));
  }

  /** The pharmacist (or medical director) assesses causality and may record the intolerance in the patient's allergies. */
  async assessReaction(id: string, input: { causality?: string; note?: string; recordAllergy?: boolean }, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(PV_ASSESSORS, 'L’imputabilité est évaluée par le pharmacien ou le médecin directeur.', actorInput);
    if (!input.causality || !(input.causality in CAUSALITY)) throw new BadRequestException('Imputabilité (OMS-UMC) requise.');
    const report = await this.prisma.pharmacovigilanceReport.findFirst({ where: { id, clinicId: actor.clinicId } });
    if (!report) throw new NotFoundException('Déclaration introuvable.');
    if (report.status !== 'DECLAREE') throw new ConflictException('Déclaration déjà évaluée.');
    return this.prisma.$transaction(async (tx) => {
      // Allergy writes are serialized with prescription safety checks on the patient lock.
      await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${`patient-workflow:${actor.clinicId}:${report.patientId}`}))`);
      let allergyId: string | null = null;
      if (input.recordAllergy && ['CERTAIN', 'PROBABLE', 'POSSIBLE'].includes(input.causality!)) {
        const allergy = await tx.allergy.create({ data: { patientId: report.patientId, substance: report.suspectedDrug, reaction: report.reaction.slice(0, 500), severity: report.seriousness.length ? 'SEVERE' : 'MODERATE', recordedById: actor.id, notes: `Pharmacovigilance ${report.number} (imputabilité ${CAUSALITY[input.causality as keyof typeof CAUSALITY].toLowerCase()})` } });
        allergyId = allergy.id;
      }
      const updated = await tx.pharmacovigilanceReport.updateMany({ where: { id, clinicId: actor.clinicId, status: 'DECLAREE' }, data: { status: 'EVALUEE', causality: input.causality, assessmentNote: text(input.note, 2000), assessedById: actor.id, assessedAt: new Date(), allergyId } });
      if (updated.count !== 1) throw new ConflictException('Déclaration déjà évaluée.');
      await tx.auditTrail.create({ data: { actorId: actor.id, entity: 'PharmacovigilanceReport', entityId: id, action: 'UPDATE', after: { status: 'EVALUEE', causality: input.causality, allergyId } } });
      return { id, status: 'EVALUEE', allergyId };
    });
  }

  /** Records the transmission to the national pharmacovigilance centre (its reference). */
  async transmitReaction(id: string, reference: string | undefined, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(PHARMACY, 'La transmission au centre national est faite par le pharmacien.', actorInput);
    const ref = text(reference, 120);
    if (!ref) throw new BadRequestException('Référence de transmission au centre national requise.');
    const updated = await this.prisma.pharmacovigilanceReport.updateMany({ where: { id, clinicId: actor.clinicId, status: 'EVALUEE' }, data: { status: 'TRANSMISE', transmittedAt: new Date(), transmittedById: actor.id, transmissionReference: ref } });
    if (updated.count !== 1) throw new ConflictException('Seule une déclaration évaluée est transmise.');
    await this.prisma.auditTrail.create({ data: { actorId: actor.id, entity: 'PharmacovigilanceReport', entityId: id, action: 'UPDATE', after: { status: 'TRANSMISE', reference: ref } } });
    return { id, status: 'TRANSMISE' };
  }
}
