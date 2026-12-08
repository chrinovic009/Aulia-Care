import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, RoleSlug } from '@prisma/client';
import { AuthenticatedActor, ClinicContextService } from '../core/clinic-context.service';
import { PrismaService } from '../prisma/prisma.service';
import { BLOOD_GROUPS } from '../registers/register-rules';
import { nextMaintenance, trackKm, transportFare, variances } from './operations-rules';

const MANAGERS: RoleSlug[] = [RoleSlug.ADMIN, RoleSlug.SUPER_ADMIN, RoleSlug.MEDICAL_DIRECTOR];
const REPORTERS: RoleSlug[] = [...MANAGERS, RoleSlug.NURSE, RoleSlug.MIDWIFE, RoleSlug.PHYSICIAN, RoleSlug.SURGEON, RoleSlug.ANESTHESIOLOGIST, RoleSlug.LAB_TECHNICIAN, RoleSlug.LAB_MANAGER, RoleSlug.RADIOLOGY_TECHNICIAN, RoleSlug.RADIOLOGIST, RoleSlug.DIALYSIS_STAFF, RoleSlug.PHARMACIST, RoleSlug.PARAMEDIC, RoleSlug.RECEPTIONIST, RoleSlug.CASHIER];
const BLOOD_BANK: RoleSlug[] = [RoleSlug.LAB_MANAGER, RoleSlug.LAB_TECHNICIAN];
const BLOOD_READERS: RoleSlug[] = [...BLOOD_BANK, RoleSlug.NURSE, RoleSlug.MIDWIFE, RoleSlug.PHYSICIAN, RoleSlug.SURGEON, RoleSlug.ANESTHESIOLOGIST, RoleSlug.MEDICAL_DIRECTOR];
const CREW: RoleSlug[] = [RoleSlug.PARAMEDIC, RoleSlug.NURSE, RoleSlug.PHYSICIAN];
const PHARMACY: RoleSlug[] = [RoleSlug.PHARMACIST];
const CATEGORIES = ['BIOMEDICAL', 'VEHICULE', 'INFORMATIQUE', 'MOBILIER', 'ENERGIE', 'GENERAL'];
const PRODUCTS = ['CGR', 'SANG_TOTAL', 'PFC', 'PLAQUETTES'];
const text = (value: unknown, max = 500) => (typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null);

/**
 * General logistics and biomedical maintenance, blood bank stock, ambulance
 * GPS tracking and transport billing, and periodic pharmacy inventory.
 */
@Injectable()
export class OperationsService {
  constructor(private readonly prisma: PrismaService, private readonly clinicContext: ClinicContextService) {}

  private async actor(input: AuthenticatedActor | undefined, roles: RoleSlug[], message = 'Action réservée au personnel concerné.') {
    const actor = await this.clinicContext.requireOperationalActor(input);
    if (!roles.some((role) => actor.primaryRole === role || actor.roles.includes(role))) throw new ForbiddenException(message);
    return actor;
  }

  // ---------- Equipment & maintenance ----------
  async equipment(actorInput?: AuthenticatedActor, now = new Date()) {
    const actor = await this.actor(actorInput, REPORTERS);
    const rows = await this.prisma.equipment.findMany({ where: { clinicId: actor.clinicId }, orderBy: [{ category: 'asc' }, { name: 'asc' }], include: { tickets: { where: { status: { not: 'DONE' } }, orderBy: { reportedAt: 'desc' } } } });
    return rows.map((row) => ({ ...row, maintenanceOverdue: Boolean(row.nextMaintenanceAt && row.nextMaintenanceAt < now && row.status !== 'RETIRED') }));
  }

  async addEquipment(input: { name?: string; category?: string; serialNumber?: string; location?: string; maintenanceIntervalDays?: number; supplier?: string; acquiredAt?: string }, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, MANAGERS, 'Inventaire du matériel tenu par l’administration.');
    const name = text(input.name, 160);
    if (!name || !CATEGORIES.includes(String(input.category))) throw new BadRequestException(`Nom et catégorie (${CATEGORIES.join(', ')}) requis.`);
    const interval = input.maintenanceIntervalDays ? Math.round(Number(input.maintenanceIntervalDays)) : null;
    if (interval !== null && (!Number.isFinite(interval) || interval < 7 || interval > 1095)) throw new BadRequestException('Périodicité de maintenance : 7 à 1 095 jours.');
    return this.prisma.equipment.create({ data: { clinicId: actor.clinicId, name, category: String(input.category), serialNumber: text(input.serialNumber, 80), location: text(input.location, 120), maintenanceIntervalDays: interval, nextMaintenanceAt: interval ? nextMaintenance(new Date(), interval) : null, supplier: text(input.supplier, 120), acquiredAt: input.acquiredAt ? new Date(input.acquiredAt) : null } });
  }

  async report(equipmentId: string, input: { kind?: string; description?: string; priority?: string }, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, REPORTERS);
    const equipment = await this.prisma.equipment.findFirst({ where: { id: equipmentId, clinicId: actor.clinicId } });
    if (!equipment) throw new NotFoundException('Matériel introuvable.');
    const kind = input.kind === 'PREVENTIVE' ? 'PREVENTIVE' : 'CORRECTIVE';
    const description = text(input.description, 2000);
    if (!description) throw new BadRequestException('Décrivez la panne ou l’intervention.');
    const priority = ['URGENTE', 'NORMAL', 'BASSE'].includes(String(input.priority)) ? String(input.priority) : 'NORMAL';
    return this.prisma.$transaction(async (tx) => {
      const ticket = await tx.maintenanceTicket.create({ data: { clinicId: actor.clinicId, equipmentId, kind, description, priority, reportedById: actor.id } });
      if (kind === 'CORRECTIVE' && equipment.status === 'IN_SERVICE') await tx.equipment.update({ where: { id: equipmentId }, data: { status: priority === 'URGENTE' ? 'BROKEN' : 'IN_SERVICE' } });
      return ticket;
    });
  }

  async closeTicket(ticketId: string, input: { resolution?: string; cost?: number; assignedTo?: string; outcome?: string }, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, MANAGERS, 'Clôture des interventions par l’administration.');
    const ticket = await this.prisma.maintenanceTicket.findFirst({ where: { id: ticketId, clinicId: actor.clinicId }, include: { equipment: true } });
    if (!ticket) throw new NotFoundException('Intervention introuvable.');
    if (ticket.status === 'DONE') throw new ConflictException('Intervention déjà clôturée.');
    const resolution = text(input.resolution, 2000);
    if (!resolution) throw new BadRequestException('Décrivez ce qui a été fait.');
    const cost = input.cost == null ? null : Number(input.cost);
    if (cost !== null && (!Number.isFinite(cost) || cost < 0)) throw new BadRequestException('Coût invalide.');
    const now = new Date();
    const status = input.outcome === 'RETIRED' ? 'RETIRED' : 'IN_SERVICE';
    return this.prisma.$transaction(async (tx) => {
      const closed = await tx.maintenanceTicket.update({ where: { id: ticketId }, data: { status: 'DONE', resolution, cost, assignedTo: text(input.assignedTo, 120) ?? ticket.assignedTo, closedById: actor.id, closedAt: now } });
      await tx.equipment.update({ where: { id: ticket.equipmentId }, data: { status, lastMaintenanceAt: now, nextMaintenanceAt: ticket.equipment.maintenanceIntervalDays && status !== 'RETIRED' ? nextMaintenance(now, ticket.equipment.maintenanceIntervalDays) : ticket.equipment.nextMaintenanceAt } });
      return closed;
    });
  }

  // ---------- Blood bank ----------
  async bloodBank(actorInput?: AuthenticatedActor, now = new Date()) {
    const actor = await this.actor(actorInput, BLOOD_READERS);
    const bags = await this.prisma.bloodBag.findMany({ where: { clinicId: actor.clinicId, status: { in: ['AVAILABLE', 'RESERVED'] } }, orderBy: { expiresAt: 'asc' } });
    const stock: Record<string, Record<string, number>> = {};
    for (const bag of bags.filter((row) => row.expiresAt > now)) { stock[bag.product] ??= {}; stock[bag.product][bag.bloodGroup] = (stock[bag.product][bag.bloodGroup] ?? 0) + 1; }
    return { bags: bags.map((bag) => ({ ...bag, expired: bag.expiresAt <= now, expiresSoon: bag.expiresAt > now && bag.expiresAt.getTime() - now.getTime() < 3 * 86_400_000 })), stock };
  }

  async receiveBag(input: { bagNumber?: string; product?: string; bloodGroup?: string; volumeMl?: number; source?: string; collectedAt?: string; expiresAt?: string }, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, BLOOD_BANK, 'Banque de sang tenue par le laboratoire.');
    const bagNumber = text(input.bagNumber, 60);
    if (!bagNumber || !PRODUCTS.includes(String(input.product)) || !BLOOD_GROUPS.includes(String(input.bloodGroup) as never)) throw new BadRequestException('N° de poche, produit et groupe requis.');
    const expiresAt = new Date(String(input.expiresAt ?? ''));
    if (Number.isNaN(expiresAt.getTime()) || expiresAt <= new Date()) throw new BadRequestException('Date de péremption future requise.');
    try {
      return await this.prisma.bloodBag.create({ data: { clinicId: actor.clinicId, bagNumber, product: String(input.product), bloodGroup: String(input.bloodGroup), volumeMl: input.volumeMl ? Math.round(Number(input.volumeMl)) : null, source: text(input.source, 120), collectedAt: input.collectedAt ? new Date(input.collectedAt) : null, expiresAt, receivedById: actor.id } });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException('Poche déjà enregistrée.');
      throw error;
    }
  }

  async updateBag(id: string, input: { action?: string; patientId?: string; reason?: string }, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, BLOOD_BANK, 'Banque de sang tenue par le laboratoire.');
    const bag = await this.prisma.bloodBag.findFirst({ where: { id, clinicId: actor.clinicId } });
    if (!bag) throw new NotFoundException('Poche introuvable.');
    if (bag.status === 'TRANSFUSED' || bag.status === 'DISCARDED') throw new ConflictException('Poche déjà sortie du stock.');
    if (input.action === 'RESERVE') {
      const patient = await this.prisma.patient.findFirst({ where: { id: String(input.patientId ?? ''), clinicId: actor.clinicId }, select: { id: true } });
      if (!patient) throw new BadRequestException('Patient introuvable.');
      return this.prisma.bloodBag.update({ where: { id }, data: { status: 'RESERVED', reservedForPatientId: patient.id } });
    }
    if (input.action === 'RELEASE') return this.prisma.bloodBag.update({ where: { id }, data: { status: 'AVAILABLE', reservedForPatientId: null } });
    if (input.action === 'DISCARD') {
      const reason = text(input.reason, 500);
      if (!reason) throw new BadRequestException('Motif de destruction requis (péremption, rupture, contrôle).');
      return this.prisma.bloodBag.update({ where: { id }, data: { status: 'DISCARDED', discardReason: reason } });
    }
    throw new BadRequestException('Action : RESERVE, RELEASE ou DISCARD.');
  }

  // ---------- Ambulance ----------
  private async mission(clinicId: string, episodeId: string) {
    const episode = await this.prisma.careEpisode.findFirst({ where: { id: episodeId, clinicId, careUnit: { kind: 'AMBULANCE' } }, select: { id: true, patientId: true, startedAt: true, endedAt: true, plannedAt: true, createdAt: true } });
    if (!episode) throw new NotFoundException('Mission d’ambulance introuvable.');
    return episode;
  }

  /** Open ambulance missions with their last known position. */
  async missions(actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, [...CREW, ...MANAGERS, RoleSlug.CASHIER, RoleSlug.FINANCE]);
    const episodes = await this.prisma.careEpisode.findMany({ where: { clinicId: actor.clinicId, careUnit: { kind: 'AMBULANCE' }, OR: [{ endedAt: null }, { endedAt: { gte: new Date(Date.now() - 2 * 86_400_000) } }] }, orderBy: { createdAt: 'desc' }, take: 50, select: { id: true, stage: true, status: true, reason: true, createdAt: true, endedAt: true, patient: { select: { id: true, firstName: true, lastName: true } } } });
    const last = await Promise.all(episodes.map((episode) => this.prisma.ambulancePosition.findFirst({ where: { episodeId: episode.id }, orderBy: { recordedAt: 'desc' }, select: { lat: true, lng: true, recordedAt: true } })));
    const billed = await this.prisma.invoice.findMany({ where: { clinicId: actor.clinicId, OR: episodes.map((episode) => ({ remarks: { startsWith: `AMB-${episode.id}` } })) }, select: { remarks: true } });
    return episodes.map((episode, index) => ({ ...episode, lastPosition: last[index], billed: billed.some((row) => row.remarks?.startsWith(`AMB-${episode.id}`)) }));
  }

  async addPosition(episodeId: string, input: { lat?: number; lng?: number; accuracyM?: number }, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, CREW, 'Position transmise par l’équipage.');
    await this.mission(actor.clinicId, episodeId);
    const lat = Number(input.lat); const lng = Number(input.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) throw new BadRequestException('Coordonnées GPS invalides.');
    return this.prisma.ambulancePosition.create({ data: { clinicId: actor.clinicId, episodeId, lat, lng, accuracyM: Number.isFinite(Number(input.accuracyM)) ? Number(input.accuracyM) : null, recordedById: actor.id } });
  }

  async track(episodeId: string, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, [...CREW, ...MANAGERS, RoleSlug.CASHIER, RoleSlug.FINANCE]);
    await this.mission(actor.clinicId, episodeId);
    const points = await this.prisma.ambulancePosition.findMany({ where: { clinicId: actor.clinicId, episodeId }, orderBy: { recordedAt: 'asc' }, select: { lat: true, lng: true, recordedAt: true, accuracyM: true } });
    return { points, km: trackKm(points.map((point) => ({ lat: point.lat, lng: point.lng, at: point.recordedAt }))), last: points.at(-1) ?? null };
  }

  async tariff(actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, [...CREW, ...MANAGERS, RoleSlug.CASHIER, RoleSlug.FINANCE]);
    const row = await this.prisma.ambulanceTariff.findUnique({ where: { clinicId: actor.clinicId } });
    return { baseFee: Number(row?.baseFee ?? 0), perKm: Number(row?.perKm ?? 0), includedKm: row?.includedKm ?? 0, nightSurchargePct: row?.nightSurchargePct ?? 0 };
  }

  async setTariff(input: { baseFee?: number; perKm?: number; includedKm?: number; nightSurchargePct?: number }, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, [RoleSlug.ADMIN, RoleSlug.SUPER_ADMIN], 'Tarif fixé par l’administration.');
    const values = { baseFee: Number(input.baseFee ?? 0), perKm: Number(input.perKm ?? 0), includedKm: Number(input.includedKm ?? 0), nightSurchargePct: Number(input.nightSurchargePct ?? 0) };
    if (Object.values(values).some((value) => !Number.isFinite(value) || value < 0) || values.nightSurchargePct > 200) throw new BadRequestException('Tarif invalide.');
    return this.prisma.ambulanceTariff.upsert({ where: { clinicId: actor.clinicId }, create: { clinicId: actor.clinicId, ...values, updatedById: actor.id }, update: { ...values, updatedById: actor.id } });
  }

  /** Bills a mission once: distance from the GPS track unless the crew enters the odometer distance. */
  async billMission(episodeId: string, input: { km?: number; night?: boolean }, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, [...CREW, RoleSlug.CASHIER, ...MANAGERS]);
    const mission = await this.mission(actor.clinicId, episodeId);
    const reference = `AMB-${episodeId}`;
    const existing = await this.prisma.invoice.findFirst({ where: { clinicId: actor.clinicId, remarks: { startsWith: reference } }, select: { id: true } });
    if (existing) throw new ConflictException('Cette mission est déjà facturée.');
    const tariff = await this.tariff(actorInput);
    if (!tariff.baseFee && !tariff.perKm) throw new BadRequestException('Le tarif du transport n’est pas encore fixé par l’administration.');
    const gps = (await this.track(episodeId, actorInput)).km;
    const km = input.km != null && Number.isFinite(Number(input.km)) && Number(input.km) >= 0 ? Math.round(Number(input.km) * 10) / 10 : gps;
    const amount = transportFare(tariff, km, Boolean(input.night));
    const label = `Transport en ambulance — ${km} km${input.night ? ' (nuit/urgence)' : ''}`;
    const invoice = await this.prisma.invoice.create({ data: { clinicId: actor.clinicId, patientId: mission.patientId, issuedById: actor.id, type: 'SERVICE', status: 'PENDING', totalAmount: amount, balanceDue: amount, remarks: `${reference} · ${label} · GPS ${gps} km` } });
    await this.prisma.invoiceLine.create({ data: { invoiceId: invoice.id, label, quantity: 1, unitPrice: amount, totalAmount: amount } });
    await this.prisma.auditTrail.create({ data: { actorId: actor.id, entity: 'Invoice', entityId: invoice.id, action: 'CREATE', after: { event: 'AMBULANCE_BILLED', episodeId, km, gps, amount } } });
    return { invoiceId: invoice.id, km, gpsKm: gps, amount };
  }

  // ---------- Pharmacy inventory ----------
  async inventories(actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, [...PHARMACY, ...MANAGERS]);
    return this.prisma.inventoryCount.findMany({ where: { clinicId: actor.clinicId }, orderBy: { startedAt: 'desc' }, take: 20, include: { _count: { select: { lines: true } } } });
  }

  async startInventory(note: string | undefined, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, PHARMACY, 'Inventaire ouvert par la pharmacie.');
    if (await this.prisma.inventoryCount.findFirst({ where: { clinicId: actor.clinicId, status: 'OPEN' }, select: { id: true } })) throw new ConflictException('Un inventaire est déjà en cours.');
    const lots = await this.prisma.stockLot.findMany({ where: { clinicId: actor.clinicId, quantity: { gt: 0 } }, select: { id: true, quantity: true } });
    return this.prisma.inventoryCount.create({ data: { clinicId: actor.clinicId, startedById: actor.id, note: text(note, 500), lines: { create: lots.map((lot) => ({ clinicId: actor.clinicId, lotId: lot.id, expected: lot.quantity })) } }, include: { _count: { select: { lines: true } } } });
  }

  async inventory(id: string, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, [...PHARMACY, ...MANAGERS]);
    const count = await this.prisma.inventoryCount.findFirst({ where: { id, clinicId: actor.clinicId }, include: { lines: { include: { lot: { select: { batchNumber: true, expiryDate: true, purchasePrice: true, medication: { select: { name: true } } } } }, orderBy: { lot: { medication: { name: 'asc' } } } } } });
    if (!count) throw new NotFoundException('Inventaire introuvable.');
    const rows = variances(count.lines.filter((line) => line.counted !== null).map((line) => ({ expected: line.expected, counted: line.counted as number, unitPrice: line.lot.purchasePrice == null ? null : Number(line.lot.purchasePrice) })));
    return { ...count, counted: count.lines.filter((line) => line.counted !== null).length, varianceValue: Math.round(rows.reduce((s, row) => s + row.value, 0) * 100) / 100, varianceLines: rows.filter((row) => row.variance !== 0).length };
  }

  async countLine(id: string, lineId: string, counted: number | undefined, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, PHARMACY, 'Comptage par la pharmacie.');
    const value = Math.round(Number(counted));
    if (!Number.isFinite(value) || value < 0) throw new BadRequestException('Quantité comptée invalide.');
    const line = await this.prisma.inventoryCountLine.findFirst({ where: { id: lineId, countId: id, clinicId: actor.clinicId }, include: { count: { select: { status: true } } } });
    if (!line) throw new NotFoundException('Ligne introuvable.');
    if (line.count.status !== 'OPEN') throw new ConflictException('Inventaire clôturé.');
    return this.prisma.inventoryCountLine.update({ where: { id: lineId }, data: { counted: value, countedById: actor.id, countedAt: new Date() } });
  }

  /** Validation by someone other than the opener: stock set to the counted quantities, each variance traced as an adjustment. */
  async validateInventory(id: string, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, [...PHARMACY, ...MANAGERS], 'Validation par la pharmacie ou la direction.');
    return this.prisma.$transaction(async (tx) => {
      const count = await tx.inventoryCount.findFirst({ where: { id, clinicId: actor.clinicId }, include: { lines: { include: { lot: true } } } });
      if (!count) throw new NotFoundException('Inventaire introuvable.');
      if (count.status !== 'OPEN') throw new ConflictException('Inventaire déjà validé.');
      if (count.startedById === actor.id) throw new ForbiddenException('L’inventaire est validé par une autre personne que celle qui l’a ouvert.');
      const missing = count.lines.filter((line) => line.counted === null).length;
      if (missing) throw new BadRequestException(`${missing} lot(s) non compté(s).`);
      let adjusted = 0;
      for (const line of count.lines) {
        // The variance is applied to the stock as it is now (movements may have happened since the line was created).
        const variance = (line.counted as number) - line.expected;
        if (!variance) continue;
        const current = await tx.stockLot.findUnique({ where: { id: line.lotId }, select: { quantity: true } });
        await tx.stockLot.update({ where: { id: line.lotId }, data: { quantity: Math.max(0, (current?.quantity ?? 0) + variance) } });
        await tx.stockTransaction.create({ data: { clinicId: actor.clinicId, medicationId: line.lot.medicationId, lotId: line.lotId, type: 'ADJUSTMENT', quantity: variance, unitPrice: line.lot.purchasePrice, reference: `INVENTAIRE-${id}`, performedById: actor.id } });
        adjusted += 1;
      }
      await tx.inventoryCount.update({ where: { id }, data: { status: 'VALIDATED', validatedById: actor.id, validatedAt: new Date() } });
      await tx.auditTrail.create({ data: { actorId: actor.id, entity: 'InventoryCount', entityId: id, action: 'APPROVE', after: { adjusted, lines: count.lines.length } } });
      return { id, adjusted, lines: count.lines.length };
    });
  }
}
