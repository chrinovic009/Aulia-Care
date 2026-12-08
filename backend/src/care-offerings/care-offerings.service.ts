import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, RoleSlug } from '@prisma/client';
import { chargeInvoiceToSubscription } from '../billing/subscription-coverage';
import { AuthenticatedActor, ClinicContextService, OperationalClinicActor } from '../core/clinic-context.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  billableOfferings,
  buildOfferingTree,
  depthUnder,
  MAX_OFFERING_DEPTH,
  normalizeOffering,
  normalizeOfferingPatch,
  OfferingInput,
  OfferingRow,
  offeringLabel,
} from './care-offering-tree';

const MANAGERS: RoleSlug[] = [RoleSlug.ADMIN, RoleSlug.SUPER_ADMIN];
/** Who may put a unit's services on a patient's invoice. Nursing care is not billed. */
export const BILLING_ROLES: RoleSlug[] = [
  RoleSlug.PHYSICIAN, RoleSlug.SURGEON, RoleSlug.ANESTHESIOLOGIST, RoleSlug.MEDICAL_DIRECTOR, RoleSlug.MIDWIFE,
  RoleSlug.RADIOLOGIST, RoleSlug.RADIOLOGY_TECHNICIAN, RoleSlug.CASHIER, RoleSlug.RECEPTIONIST, RoleSlug.ADMIN, RoleSlug.SUPER_ADMIN,
];

const ROW_SELECT = { id: true, parentId: true, name: true, code: true, description: true, price: true, active: true, position: true } as const;
type DbRow = { id: string; parentId: string | null; name: string; code: string | null; description: string | null; price: Prisma.Decimal | null; active: boolean; position: number };
const toRow = (row: DbRow): OfferingRow => ({ ...row, price: row.price === null ? null : Number(row.price) });

const personName = (user?: { firstName?: string | null; lastName?: string | null; displayName?: string | null } | null) =>
  user ? [user.firstName, user.lastName].filter(Boolean).join(' ').trim() || user.displayName || null : null;

export type BillItem = { offeringId: string; quantity?: number };

/**
 * Services of each unit and their prices. The administration names the
 * person in charge of each unit; that person (and the administration) builds
 * the unit's services and sub-services and sets their prices. Prices are
 * historised and billed as they stand on the day.
 */
@Injectable()
export class CareOfferingsService {
  constructor(private readonly prisma: PrismaService, private readonly clinicContext: ClinicContextService) {}

  private has(actor: OperationalClinicActor, roles: RoleSlug[]) {
    return roles.some((role) => actor.primaryRole === role || actor.roles.includes(role));
  }

  private invalid(error: unknown): never {
    if (error instanceof RangeError) throw new BadRequestException(error.message);
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new ConflictException('Un service actif porte déjà ce nom au même niveau.');
    }
    throw error;
  }

  private async managedUnitIds(actor: OperationalClinicActor) {
    const rows = await this.prisma.serviceUnitResponsable.findMany({ where: { clinicId: actor.clinicId, userId: actor.id, active: true }, select: { serviceUnitId: true } });
    return new Set(rows.map((row) => row.serviceUnitId));
  }

  private async canManage(actor: OperationalClinicActor, unitId: string) {
    return this.has(actor, MANAGERS) || (await this.managedUnitIds(actor)).has(unitId);
  }

  private async requireUnit(actor: OperationalClinicActor, unitId: string) {
    const unit = await this.prisma.serviceUnit.findFirst({
      where: { id: unitId, clinicId: actor.clinicId, deletedAt: null },
      select: { id: true, name: true, active: true, department: { select: { id: true, name: true, type: true } } },
    });
    if (!unit) throw new NotFoundException('Unité introuvable dans cet établissement.');
    return unit;
  }

  private async requireManage(actor: OperationalClinicActor, unitId: string) {
    if (!(await this.canManage(actor, unitId))) {
      throw new ForbiddenException('Seul le responsable de cette unité (ou l’administration) crée ses services et fixe leurs prix.');
    }
  }

  /** Units the actor runs (all units for the administration), with their responsables. */
  async units(actorInput?: AuthenticatedActor) {
    const actor = await this.clinicContext.requireOperationalActor(actorInput);
    const isManager = this.has(actor, MANAGERS);
    const managed = await this.managedUnitIds(actor);
    if (!isManager && !managed.size) return { isManager, canBill: this.has(actor, BILLING_ROLES), units: [] };
    const units = await this.prisma.serviceUnit.findMany({
      where: { clinicId: actor.clinicId, deletedAt: null, ...(isManager ? {} : { id: { in: [...managed] } }) },
      orderBy: [{ department: { name: 'asc' } }, { name: 'asc' }],
      select: {
        id: true, name: true, active: true,
        department: { select: { id: true, name: true, type: true } },
        responsables: { where: { active: true }, select: { user: { select: { id: true, firstName: true, lastName: true, displayName: true, primaryRole: true } } } },
        _count: { select: { offerings: { where: { active: true } } } },
      },
    });
    return {
      isManager,
      canBill: this.has(actor, BILLING_ROLES) || managed.size > 0,
      units: units.map((unit) => ({
        id: unit.id,
        name: unit.name,
        active: unit.active,
        department: unit.department,
        offerings: unit._count.offerings,
        responsables: unit.responsables.map((item) => ({ id: item.user.id, name: personName(item.user), role: item.user.primaryRole })),
        canManage: isManager || managed.has(unit.id),
      })),
    };
  }

  private async unitRows(clinicId: string, unitId: string) {
    const rows = await this.prisma.careOffering.findMany({ where: { clinicId, serviceUnitId: unitId }, select: ROW_SELECT });
    return rows.map(toRow);
  }

  /** The unit's services, nested, with their prices. */
  async tree(unitId: string, actorInput?: AuthenticatedActor) {
    const actor = await this.clinicContext.requireOperationalActor(actorInput);
    const unit = await this.requireUnit(actor, unitId);
    const canManage = await this.canManage(actor, unit.id);
    if (!canManage && !this.has(actor, BILLING_ROLES)) throw new ForbiddenException('Accès réservé au responsable de l’unité.');
    const rows = await this.unitRows(actor.clinicId, unit.id);
    return { unit, canManage, maxDepth: MAX_OFFERING_DEPTH, items: buildOfferingTree(canManage ? rows : rows.filter((row) => row.active)) };
  }

  async create(unitId: string, input: OfferingInput & { parentId?: string | null }, actorInput?: AuthenticatedActor) {
    const actor = await this.clinicContext.requireOperationalActor(actorInput);
    const unit = await this.requireUnit(actor, unitId);
    await this.requireManage(actor, unit.id);
    let data: ReturnType<typeof normalizeOffering>;
    try { data = normalizeOffering(input); } catch (error) { this.invalid(error); }
    const rows = await this.unitRows(actor.clinicId, unit.id);
    const parentId = input.parentId || null;
    if (parentId) {
      const parent = rows.find((row) => row.id === parentId);
      if (!parent) throw new BadRequestException('Le service parent n’appartient pas à cette unité.');
      if (!parent.active) throw new BadRequestException('Réactivez d’abord le service parent.');
    }
    if (depthUnder(rows, parentId) > MAX_OFFERING_DEPTH) throw new BadRequestException(`Au plus ${MAX_OFFERING_DEPTH} niveaux de sous-services.`);
    const position = rows.filter((row) => row.parentId === parentId).reduce((max, row) => Math.max(max, row.position + 1), 0);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const created = await tx.careOffering.create({
          data: { clinicId: actor.clinicId, serviceUnitId: unit.id, parentId, ...data, position, createdById: actor.id },
          select: ROW_SELECT,
        });
        if (data.price !== null) await tx.careOfferingPrice.create({ data: { clinicId: actor.clinicId, offeringId: created.id, amount: data.price, setById: actor.id } });
        return toRow(created);
      });
    } catch (error) { this.invalid(error); }
  }

  async update(id: string, input: OfferingInput & { active?: boolean }, actorInput?: AuthenticatedActor) {
    const actor = await this.clinicContext.requireOperationalActor(actorInput);
    const existing = await this.prisma.careOffering.findFirst({ where: { id, clinicId: actor.clinicId }, select: { ...ROW_SELECT, serviceUnitId: true } });
    if (!existing) throw new NotFoundException('Service introuvable.');
    await this.requireManage(actor, existing.serviceUnitId);
    let patch: ReturnType<typeof normalizeOfferingPatch>;
    try { patch = normalizeOfferingPatch(input); } catch (error) { this.invalid(error); }
    const current = existing.price === null ? null : Number(existing.price);
    const priceChanged = patch.price !== undefined && patch.price !== current;
    const now = new Date();
    try {
      return await this.prisma.$transaction(async (tx) => {
        const updated = await tx.careOffering.update({
          where: { id: existing.id },
          data: { ...patch, ...(input.active !== undefined ? { active: Boolean(input.active) } : {}) },
          select: ROW_SELECT,
        });
        if (priceChanged) {
          // A price is never rewritten: the previous one ends, the new one starts.
          await tx.careOfferingPrice.updateMany({ where: { offeringId: existing.id, endsAt: null }, data: { endsAt: now } });
          await tx.careOfferingPrice.create({ data: { clinicId: actor.clinicId, offeringId: existing.id, amount: patch.price ?? null, startsAt: now, setById: actor.id } });
        }
        return toRow(updated);
      });
    } catch (error) { this.invalid(error); }
  }

  /** Price history of a service, most recent first. */
  async prices(id: string, actorInput?: AuthenticatedActor) {
    const actor = await this.clinicContext.requireOperationalActor(actorInput);
    const offering = await this.prisma.careOffering.findFirst({ where: { id, clinicId: actor.clinicId }, select: { id: true, name: true, serviceUnitId: true } });
    if (!offering) throw new NotFoundException('Service introuvable.');
    if (!(await this.canManage(actor, offering.serviceUnitId)) && !this.has(actor, BILLING_ROLES)) throw new ForbiddenException('Accès réservé au responsable de l’unité.');
    const prices = await this.prisma.careOfferingPrice.findMany({ where: { offeringId: offering.id }, orderBy: { startsAt: 'desc' }, take: 50 });
    const setters = [...new Set(prices.map((price) => price.setById).filter((value): value is string => Boolean(value)))];
    const users = setters.length ? await this.prisma.user.findMany({ where: { id: { in: setters }, clinicId: actor.clinicId }, select: { id: true, firstName: true, lastName: true, displayName: true } }) : [];
    const names = new Map(users.map((user) => [user.id, personName(user)]));
    return prices.map((price) => ({ id: price.id, amount: price.amount === null ? null : Number(price.amount), startsAt: price.startsAt, endsAt: price.endsAt, setBy: price.setById ? names.get(price.setById) ?? null : null }));
  }

  /** Staff who may be named responsable of a unit (administration only). */
  async candidates(actorInput?: AuthenticatedActor) {
    const actor = await this.clinicContext.requireOperationalActor(actorInput);
    if (!this.has(actor, MANAGERS)) throw new ForbiddenException('Réservé à l’administration.');
    const users = await this.prisma.user.findMany({
      where: { clinicId: actor.clinicId, status: 'ACTIVE', deletedAt: null, NOT: { primaryRole: RoleSlug.PATIENT } },
      orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
      select: { id: true, firstName: true, lastName: true, displayName: true, primaryRole: true },
      take: 1000,
    });
    return users.map((user) => ({ id: user.id, name: personName(user), role: user.primaryRole }));
  }

  /** The administration names the person(s) in charge of a unit. */
  async setResponsables(unitId: string, userIds: string[], actorInput?: AuthenticatedActor) {
    const actor = await this.clinicContext.requireOperationalActor(actorInput);
    if (!this.has(actor, MANAGERS)) throw new ForbiddenException('Seule l’administration nomme le responsable d’une unité.');
    const unit = await this.requireUnit(actor, unitId);
    const ids = [...new Set((userIds ?? []).map(String).filter(Boolean))];
    if (ids.length > 5) throw new BadRequestException('Au plus 5 responsables par unité.');
    const users = ids.length
      ? await this.prisma.user.findMany({ where: { id: { in: ids }, clinicId: actor.clinicId, status: 'ACTIVE', deletedAt: null, NOT: { primaryRole: RoleSlug.PATIENT } }, select: { id: true } })
      : [];
    if (users.length !== ids.length) throw new BadRequestException('Un responsable choisi n’est pas un membre actif du personnel.');
    await this.prisma.$transaction(async (tx) => {
      await tx.serviceUnitResponsable.updateMany({ where: { serviceUnitId: unit.id, clinicId: actor.clinicId, userId: { notIn: ids } }, data: { active: false } });
      for (const userId of ids) {
        await tx.serviceUnitResponsable.upsert({
          where: { serviceUnitId_userId: { serviceUnitId: unit.id, userId } },
          update: { active: true, assignedById: actor.id },
          create: { clinicId: actor.clinicId, serviceUnitId: unit.id, userId, assignedById: actor.id },
        });
      }
    });
    return (await this.units(actorInput)).units.find((item) => item.id === unit.id) ?? null;
  }

  /** Every service that can be billed today, with its unit and its place in the tree. */
  async catalogue(search: string | undefined, actorInput?: AuthenticatedActor) {
    const actor = await this.clinicContext.requireOperationalActor(actorInput);
    const managed = await this.managedUnitIds(actor);
    if (!this.has(actor, BILLING_ROLES) && !managed.size) throw new ForbiddenException('Facturation des prestations non autorisée pour ce rôle.');
    const rows = await this.prisma.careOffering.findMany({
      where: { clinicId: actor.clinicId, serviceUnit: { deletedAt: null, active: true } },
      select: { ...ROW_SELECT, serviceUnitId: true },
    });
    const units = await this.prisma.serviceUnit.findMany({
      where: { id: { in: [...new Set(rows.map((row) => row.serviceUnitId))] }, clinicId: actor.clinicId },
      select: { id: true, name: true, department: { select: { name: true } } },
    });
    const query = (search ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
    const plain = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    return units.flatMap((unit) =>
      billableOfferings(rows.filter((row) => row.serviceUnitId === unit.id).map(toRow))
        .filter((node) => !query || plain(`${unit.name} ${node.path.join(' ')} ${node.code ?? ''}`).includes(query))
        .map((node) => ({ id: node.id, code: node.code, name: node.name, path: node.path, label: offeringLabel(node.path), price: node.price as number, unit: { id: unit.id, name: unit.name, department: unit.department.name } })),
    ).sort((a, b) => a.unit.name.localeCompare(b.unit.name, 'fr') || a.label.localeCompare(b.label, 'fr')).slice(0, 300);
  }

  /** Patients to bill: name or phone, a short list (billing roles only). */
  async patients(search: string | undefined, actorInput?: AuthenticatedActor) {
    const actor = await this.clinicContext.requireOperationalActor(actorInput);
    const managed = await this.managedUnitIds(actor);
    if (!this.has(actor, BILLING_ROLES) && !managed.size) throw new ForbiddenException('Facturation des prestations non autorisée pour ce rôle.');
    const parts = (search ?? '').trim().slice(0, 60).split(/\s+/).filter(Boolean).slice(0, 3);
    if (!parts.length) return [];
    const patients = await this.prisma.patient.findMany({
      where: {
        clinicId: actor.clinicId, deletedAt: null,
        AND: parts.map((part) => ({ OR: [
          { firstName: { contains: part, mode: 'insensitive' as const } },
          { lastName: { contains: part, mode: 'insensitive' as const } },
          { middleName: { contains: part, mode: 'insensitive' as const } },
          { phone: { contains: part } },
        ] })),
      },
      orderBy: { updatedAt: 'desc' },
      take: 15,
      select: { id: true, firstName: true, middleName: true, lastName: true, gender: true, dateOfBirth: true, phone: true },
    });
    return patients.map((patient) => ({ id: patient.id, name: [patient.firstName, patient.middleName, patient.lastName].filter(Boolean).join(' '), gender: patient.gender, dateOfBirth: patient.dateOfBirth, phone: patient.phone }));
  }

  /** Puts services on the patient's invoice, at today's prices; the cashier collects it. */
  async invoice(input: { patientId?: string; items?: BillItem[]; note?: string }, actorInput?: AuthenticatedActor) {
    const actor = await this.clinicContext.requireOperationalActor(actorInput);
    const managed = await this.managedUnitIds(actor);
    if (!this.has(actor, BILLING_ROLES) && !managed.size) throw new ForbiddenException('Facturation des prestations non autorisée pour ce rôle.');
    const items = (input.items ?? []).filter((item) => item?.offeringId);
    if (!items.length) throw new BadRequestException('Choisissez au moins une prestation.');
    if (items.length > 30) throw new BadRequestException('Au plus 30 prestations par facture.');
    const quantities = new Map<string, number>();
    for (const item of items) {
      const quantity = Number(item.quantity ?? 1);
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 50) throw new BadRequestException('Quantité invalide (1 à 50).');
      quantities.set(item.offeringId, (quantities.get(item.offeringId) ?? 0) + quantity);
    }
    const patient = await this.prisma.patient.findFirst({ where: { id: String(input.patientId ?? ''), clinicId: actor.clinicId, deletedAt: null }, select: { id: true } });
    if (!patient) throw new NotFoundException('Patient introuvable dans cet établissement.');

    const chosen = await this.prisma.careOffering.findMany({
      where: { id: { in: [...quantities.keys()] }, clinicId: actor.clinicId },
      select: { id: true, serviceUnitId: true, serviceUnit: { select: { name: true, active: true, deletedAt: true, department: { select: { type: true } } } } },
    });
    if (chosen.length !== quantities.size) throw new BadRequestException('Une prestation choisie n’existe pas dans cet établissement.');
    const unitIds = [...new Set(chosen.map((item) => item.serviceUnitId))];
    const rows = await this.prisma.careOffering.findMany({ where: { clinicId: actor.clinicId, serviceUnitId: { in: unitIds } }, select: ROW_SELECT });
    const billable = new Map(billableOfferings(rows.map(toRow)).map((node) => [node.id, node]));
    const lines = chosen.map((item) => {
      const node = billable.get(item.id);
      if (!node || !item.serviceUnit.active || item.serviceUnit.deletedAt) throw new BadRequestException('Une prestation choisie n’est plus active ou n’a pas de tarif.');
      const quantity = quantities.get(item.id) as number;
      const unitPrice = node.price as number;
      return { offeringId: item.id, label: `${item.serviceUnit.name} — ${offeringLabel(node.path)}`, quantity, unitPrice, total: Math.round(unitPrice * quantity * 100) / 100, surgery: item.serviceUnit.department.type === 'SURGERY' };
    });
    const total = lines.reduce((sum, line) => sum + line.total, 0);
    const note = (input.note ?? '').toString().trim().slice(0, 300);
    const units = [...new Set(chosen.map((item) => item.serviceUnit.name))].join(', ');

    const invoice = await this.prisma.$transaction(async (tx) => {
      const created = await tx.invoice.create({
        data: {
          clinicId: actor.clinicId, patientId: patient.id, issuedById: actor.id,
          type: lines.every((line) => line.surgery) ? 'SURGERY' : 'SERVICE', status: 'PENDING',
          totalAmount: total, balanceDue: total,
          remarks: [`CareOffering - Prestations ${units}`, note || null].filter(Boolean).join(' — '),
        },
        select: { id: true },
      });
      await tx.invoiceLine.createMany({
        data: lines.map((line) => ({ invoiceId: created.id, careOfferingId: line.offeringId, label: line.label, quantity: line.quantity, unitPrice: line.unitPrice, totalAmount: line.total })),
      });
      await chargeInvoiceToSubscription(tx, patient.id, actor.clinicId, created.id, `Prestations ${units}`, total, null);
      return tx.invoice.findUniqueOrThrow({ where: { id: created.id }, select: { id: true, status: true, totalAmount: true } });
    });
    return { invoiceId: invoice.id, status: invoice.status, total: Number(invoice.totalAmount), lines: lines.map((line) => ({ offeringId: line.offeringId, label: line.label, quantity: line.quantity, unitPrice: line.unitPrice, total: line.total })) };
  }
}
