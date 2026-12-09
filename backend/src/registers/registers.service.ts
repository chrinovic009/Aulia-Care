import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, RoleSlug } from '@prisma/client';
import { AuthenticatedActor, ClinicContextService } from '../core/clinic-context.service';
import { PrismaService } from '../prisma/prisma.service';
import { bagIssuable } from '../operations/operations-rules';
import { BLOOD_GROUPS, BloodGroup, isCompatible, Movement, nextBalance, ProductType, WITNESSED } from './register-rules';

const DRUG_KEEPERS: RoleSlug[] = [RoleSlug.PHARMACIST, RoleSlug.ANESTHESIOLOGIST, RoleSlug.NURSE, RoleSlug.MIDWIFE, RoleSlug.PHYSICIAN, RoleSlug.SURGEON];
const DRUG_READERS: RoleSlug[] = [...DRUG_KEEPERS, RoleSlug.MEDICAL_DIRECTOR, RoleSlug.ADMIN, RoleSlug.SUPER_ADMIN];
const TRANSFUSERS: RoleSlug[] = [RoleSlug.NURSE, RoleSlug.MIDWIFE, RoleSlug.PHYSICIAN, RoleSlug.ANESTHESIOLOGIST, RoleSlug.SURGEON, RoleSlug.DIALYSIS_STAFF];
const TRANSFUSION_READERS: RoleSlug[] = [...TRANSFUSERS, RoleSlug.LAB_MANAGER, RoleSlug.LAB_TECHNICIAN, RoleSlug.MEDICAL_DIRECTOR];
const MOVEMENTS: Movement[] = ['RECEPTION', 'DISPENSE', 'RETURN', 'DESTRUCTION', 'INVENTORY'];
const PRODUCTS: ProductType[] = ['CGR', 'SANG_TOTAL', 'PFC', 'PLAQUETTES'];
/** Checks done at the bedside before any transfusion, all required. */
export const BEDSIDE_CHECKS = ['IDENTITE_PATIENT', 'CONCORDANCE_PRESCRIPTION', 'CONCORDANCE_POCHE', 'CONTROLE_ULTIME_GROUPE', 'INTEGRITE_PEREMPTION', 'CONSTANTES_AVANT'] as const;
const REACTIONS = ['AUCUNE', 'FRISSONS_FIEVRE', 'URTICAIRE', 'DYSPNEE', 'HYPOTENSION', 'HEMOLYSE_SUSPECTEE', 'AUTRE'];
const text = (value: unknown, max = 500) => (typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null);
const userBrief = { id: true, firstName: true, lastName: true } as const;

/**
 * Controlled-drug register and transfusion traceability. Register lines are
 * never edited: each movement keeps the balance before and after, its author
 * and, for dispensing, destruction and inventory, a second person who
 * countersigns from their own session. A transfusion starts only with a
 * compatible, non-expired bag and every bedside check, done by two people.
 */
@Injectable()
export class RegistersService {
  constructor(private readonly prisma: PrismaService, private readonly clinicContext: ClinicContextService) {}

  private async actor(input: AuthenticatedActor | undefined, roles: RoleSlug[], message: string) {
    const actor = await this.clinicContext.requireOperationalActor(input);
    if (!roles.some((role) => actor.primaryRole === role || actor.roles.includes(role))) throw new ForbiddenException(message);
    return actor;
  }

  /** The second person must be another active member of the same establishment with a care role. */
  private async colleague(clinicId: string, userId: unknown, actorId: string, roles: RoleSlug[], label: string) {
    const id = String(userId ?? '');
    if (!id) throw new BadRequestException(`Désignez ${label}.`);
    if (id === actorId) throw new BadRequestException(`${label[0].toUpperCase()}${label.slice(1)} doit être une autre personne.`);
    const user = await this.prisma.user.findFirst({ where: { id, clinicId, status: 'ACTIVE', deletedAt: null, OR: [{ primaryRole: { in: roles } }, { roles: { some: { active: true, role: { slug: { in: roles } } } } }] }, select: userBrief });
    if (!user) throw new BadRequestException(`${label[0].toUpperCase()}${label.slice(1)} doit être un soignant actif de l’établissement.`);
    return user;
  }

  async colleagues(actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, [...DRUG_READERS, ...TRANSFUSION_READERS], 'Réservé au personnel soignant.');
    return this.prisma.user.findMany({ where: { clinicId: actor.clinicId, status: 'ACTIVE', deletedAt: null, id: { not: actor.id }, OR: [{ primaryRole: { in: [...DRUG_KEEPERS, ...TRANSFUSERS] } }, { roles: { some: { active: true, role: { slug: { in: [...DRUG_KEEPERS, ...TRANSFUSERS] } } } } }] }, select: userBrief, orderBy: { lastName: 'asc' } });
  }

  // ---------- Controlled drugs ----------

  async drugs(actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, DRUG_READERS, 'Registre des stupéfiants réservé aux soignants habilités.');
    const [drugs, pending] = await Promise.all([
      this.prisma.controlledDrug.findMany({ where: { clinicId: actor.clinicId }, orderBy: { name: 'asc' } }),
      this.prisma.controlledDrugMovement.findMany({ where: { clinicId: actor.clinicId, witnessId: actor.id, witnessedAt: null }, orderBy: { occurredAt: 'asc' }, include: { drug: { select: { name: true, form: true, unit: true } } } }),
    ]);
    return {
      drugs: drugs.map((drug) => ({ ...drug, balance: Number(drug.balance), alertBelow: drug.alertBelow == null ? null : Number(drug.alertBelow), low: drug.alertBelow != null && Number(drug.balance) <= Number(drug.alertBelow) })),
      toCountersign: pending.map((row) => ({ ...row, quantity: Number(row.quantity), balanceBefore: Number(row.balanceBefore), balanceAfter: Number(row.balanceAfter) })),
    };
  }

  async createDrug(input: { name?: string; form?: string; unit?: string; alertBelow?: number }, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, [RoleSlug.PHARMACIST, RoleSlug.MEDICAL_DIRECTOR, RoleSlug.ADMIN, RoleSlug.SUPER_ADMIN], 'La liste des stupéfiants est tenue par la pharmacie.');
    const name = text(input.name, 120);
    if (!name) throw new BadRequestException('Nom du produit requis.');
    const alertBelow = input.alertBelow == null ? null : Number(input.alertBelow);
    if (alertBelow != null && (!Number.isFinite(alertBelow) || alertBelow < 0)) throw new BadRequestException('Seuil d’alerte invalide.');
    try {
      return await this.prisma.controlledDrug.create({ data: { clinicId: actor.clinicId, name, form: text(input.form, 80), unit: text(input.unit, 30) ?? 'unité', alertBelow } });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException('Ce produit figure déjà au registre.');
      throw error;
    }
  }

  async movement(drugId: string, input: { movement?: string; quantity?: number; patientId?: string; prescriber?: string; service?: string; lot?: string; expiry?: string; supplier?: string; reason?: string; witnessId?: string }, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, DRUG_KEEPERS, 'Mouvement réservé aux soignants habilités.');
    const movement = String(input.movement ?? '') as Movement;
    if (!MOVEMENTS.includes(movement)) throw new BadRequestException('Type de mouvement invalide.');
    if (movement === 'RECEPTION' && !actor.roles.includes(RoleSlug.PHARMACIST) && actor.primaryRole !== RoleSlug.PHARMACIST) throw new ForbiddenException('Seule la pharmacie réceptionne les stupéfiants.');
    const quantity = Number(input.quantity);
    const patientId = text(input.patientId, 64);
    const prescriber = text(input.prescriber, 160);
    const reason = text(input.reason, 1000);
    if (movement === 'DISPENSE' && (!patientId || !prescriber)) throw new BadRequestException('Une dispensation de stupéfiant est nominative : patient et prescripteur requis.');
    if ((movement === 'DESTRUCTION' || movement === 'INVENTORY' || movement === 'RETURN') && !reason) throw new BadRequestException('Motif requis pour ce mouvement.');
    if (patientId && !(await this.prisma.patient.findFirst({ where: { id: patientId, clinicId: actor.clinicId }, select: { id: true } }))) throw new BadRequestException('Patient introuvable dans l’établissement.');
    const witness = WITNESSED.includes(movement) ? await this.colleague(actor.clinicId, input.witnessId, actor.id, DRUG_KEEPERS, 'le témoin') : null;
    return this.prisma.$transaction(async (tx) => {
      // Lock the drug row so two simultaneous movements never compute from the same balance.
      await tx.$queryRaw`SELECT id FROM "ControlledDrug" WHERE id = ${drugId} FOR UPDATE`;
      const drug = await tx.controlledDrug.findFirst({ where: { id: drugId, clinicId: actor.clinicId } });
      if (!drug) throw new NotFoundException('Produit introuvable au registre.');
      if (!drug.active) throw new ConflictException('Produit retiré du registre.');
      let after: number;
      try { after = nextBalance(Number(drug.balance), movement, quantity); } catch (error) { throw new BadRequestException((error as Error).message); }
      const row = await tx.controlledDrugMovement.create({
        data: {
          clinicId: actor.clinicId, drugId, movement, quantity: movement === 'INVENTORY' ? Math.abs(after - Number(drug.balance)) : quantity,
          balanceBefore: drug.balance, balanceAfter: after, patientId, prescriber, service: text(input.service, 80),
          lot: text(input.lot, 60), expiry: input.expiry ? new Date(input.expiry) : null, supplier: text(input.supplier, 120), reason,
          performedById: actor.id, witnessId: witness?.id ?? null,
        },
      });
      await tx.controlledDrug.update({ where: { id: drugId }, data: { balance: after } });
      await tx.auditTrail.create({ data: { actorId: actor.id, entity: 'ControlledDrugMovement', entityId: row.id, action: 'CREATE', after: { drugId, movement, quantity, balanceBefore: Number(drug.balance), balanceAfter: after, witnessId: witness?.id ?? null } } });
      return { ...row, quantity: Number(row.quantity), balanceBefore: Number(row.balanceBefore), balanceAfter: after };
    });
  }

  /** The witness countersigns from their own session; nobody else can. */
  async countersign(movementId: string, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, DRUG_KEEPERS, 'Contre-signature réservée aux soignants habilités.');
    const row = await this.prisma.controlledDrugMovement.findFirst({ where: { id: movementId, clinicId: actor.clinicId } });
    if (!row) throw new NotFoundException('Mouvement introuvable.');
    if (row.witnessId !== actor.id) throw new ForbiddenException('Seul le témoin désigné peut contre-signer.');
    if (row.witnessedAt) throw new ConflictException('Mouvement déjà contre-signé.');
    const updated = await this.prisma.controlledDrugMovement.update({ where: { id: row.id }, data: { witnessedAt: new Date() } });
    await this.prisma.auditTrail.create({ data: { actorId: actor.id, entity: 'ControlledDrugMovement', entityId: row.id, action: 'UPDATE', after: { event: 'COUNTERSIGNED' } } });
    return updated;
  }

  async register(drugId: string, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, DRUG_READERS, 'Registre des stupéfiants réservé aux soignants habilités.');
    const drug = await this.prisma.controlledDrug.findFirst({ where: { id: drugId, clinicId: actor.clinicId } });
    if (!drug) throw new NotFoundException('Produit introuvable au registre.');
    const rows = await this.prisma.controlledDrugMovement.findMany({ where: { drugId }, orderBy: { occurredAt: 'desc' }, take: 500, include: { patient: { select: { id: true, firstName: true, lastName: true } } } });
    const people = await this.prisma.user.findMany({ where: { id: { in: [...new Set(rows.flatMap((row) => [row.performedById, row.witnessId].filter(Boolean) as string[]))] } }, select: userBrief });
    const name = (id: string | null) => { const user = people.find((person) => person.id === id); return user ? `${user.firstName} ${user.lastName}` : null; };
    return {
      drug: { ...drug, balance: Number(drug.balance) },
      movements: rows.map((row) => ({ ...row, quantity: Number(row.quantity), balanceBefore: Number(row.balanceBefore), balanceAfter: Number(row.balanceAfter), performedBy: name(row.performedById), witness: name(row.witnessId) })),
    };
  }

  // ---------- Transfusions ----------

  async transfusions(actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, TRANSFUSION_READERS, 'Réservé au personnel soignant.');
    const rows = await this.prisma.transfusion.findMany({ where: { clinicId: actor.clinicId, startedAt: { gte: new Date(Date.now() - 90 * 86_400_000) } }, orderBy: { startedAt: 'desc' }, take: 300, include: { patient: { select: { id: true, firstName: true, lastName: true } } } });
    return { transfusions: rows, bedsideChecks: BEDSIDE_CHECKS, reactions: REACTIONS, products: PRODUCTS, groups: BLOOD_GROUPS };
  }

  async startTransfusion(input: { patientId?: string; product?: string; bagNumber?: string; bagGroup?: string; patientGroup?: string; bagExpiry?: string; crossmatchDone?: boolean; bedsideChecks?: string[]; prescriber?: string; checkedById?: string }, actorInput?: AuthenticatedActor, now = new Date()) {
    const actor = await this.actor(actorInput, TRANSFUSERS, 'Pose de transfusion réservée aux soignants.');
    const product = String(input.product ?? '') as ProductType;
    const bagGroup = String(input.bagGroup ?? '') as BloodGroup;
    const patientGroup = String(input.patientGroup ?? '') as BloodGroup;
    const bagNumber = text(input.bagNumber, 60);
    if (!PRODUCTS.includes(product)) throw new BadRequestException('Produit sanguin invalide.');
    if (!BLOOD_GROUPS.includes(bagGroup) || !BLOOD_GROUPS.includes(patientGroup)) throw new BadRequestException('Groupes sanguins invalides.');
    if (!bagNumber) throw new BadRequestException('Numéro de poche requis.');
    const patient = await this.prisma.patient.findFirst({ where: { id: String(input.patientId ?? ''), clinicId: actor.clinicId }, select: { id: true } });
    if (!patient) throw new BadRequestException('Patient introuvable.');
    const checks = Array.isArray(input.bedsideChecks) ? input.bedsideChecks : [];
    const missing = BEDSIDE_CHECKS.filter((check) => !checks.includes(check));
    if (missing.length) throw new BadRequestException(`Contrôles au lit manquants : ${missing.join(', ')}.`);
    if ((product === 'CGR' || product === 'SANG_TOTAL') && !input.crossmatchDone) throw new BadRequestException('Épreuve de compatibilité requise pour les globules rouges et le sang total.');
    if (!isCompatible(product, bagGroup, patientGroup)) throw new BadRequestException(`Poche ${bagGroup} incompatible avec un receveur ${patientGroup} pour ce produit : transfusion bloquée.`);
    const expiry = input.bagExpiry ? new Date(input.bagExpiry) : null;
    if (!expiry || Number.isNaN(expiry.getTime())) throw new BadRequestException('Date de péremption de la poche requise.');
    if (expiry.getTime() < new Date(now.toISOString().slice(0, 10)).getTime()) throw new BadRequestException('Poche périmée : transfusion bloquée.');
    const checker = await this.colleague(actor.clinicId, input.checkedById, actor.id, TRANSFUSERS, 'le second contrôleur');
    // A bag held by the establishment's blood bank must match the stock record and leaves the stock.
    const bag = await this.prisma.bloodBag.findFirst({ where: { clinicId: actor.clinicId, bagNumber } });
    if (bag) {
      const refusal = bagIssuable({ ...bag, group: bag.bloodGroup }, { patientId: patient.id, group: bagGroup, product }, now);
      if (refusal) throw new BadRequestException(refusal);
    }
    try {
      return await this.prisma.$transaction(async (tx) => {
        if (bag) {
          const taken = await tx.bloodBag.updateMany({ where: { id: bag.id, status: { in: ['AVAILABLE', 'RESERVED'] } }, data: { status: 'TRANSFUSED', issuedAt: now } });
          if (!taken.count) throw new ConflictException('Poche déjà délivrée.');
        }
        const row = await tx.transfusion.create({
          data: { clinicId: actor.clinicId, patientId: patient.id, product, bagNumber, bagGroup, patientGroup, bagExpiry: expiry, crossmatchDone: Boolean(input.crossmatchDone), bedsideChecks: checks.join(','), prescriber: text(input.prescriber, 160), startedById: actor.id, checkedById: checker.id },
        });
        await tx.auditTrail.create({ data: { actorId: actor.id, entity: 'Transfusion', entityId: row.id, action: 'CREATE', after: { patientId: patient.id, product, bagNumber, bagGroup, patientGroup, checkedById: checker.id, fromBloodBank: Boolean(bag) } } });
        return row;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException('Cette poche a déjà été transfusée.');
      throw error;
    }
  }

  async confirmCheck(id: string, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, TRANSFUSERS, 'Réservé aux soignants.');
    const row = await this.prisma.transfusion.findFirst({ where: { id, clinicId: actor.clinicId } });
    if (!row) throw new NotFoundException('Transfusion introuvable.');
    if (row.checkedById !== actor.id) throw new ForbiddenException('Seul le second contrôleur désigné peut confirmer.');
    if (row.checkConfirmedAt) throw new ConflictException('Contrôle déjà confirmé.');
    return this.prisma.transfusion.update({ where: { id }, data: { checkConfirmedAt: new Date() } });
  }

  async endTransfusion(id: string, input: { volumeMl?: number; reaction?: string; reactionDetails?: string }, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, TRANSFUSERS, 'Réservé aux soignants.');
    const row = await this.prisma.transfusion.findFirst({ where: { id, clinicId: actor.clinicId } });
    if (!row) throw new NotFoundException('Transfusion introuvable.');
    if (row.status !== 'IN_PROGRESS') throw new ConflictException('Transfusion déjà terminée.');
    const reaction = String(input.reaction ?? 'AUCUNE');
    if (!REACTIONS.includes(reaction)) throw new BadRequestException('Réaction invalide.');
    const details = text(input.reactionDetails, 2000);
    if (reaction !== 'AUCUNE' && !details) throw new BadRequestException('Décrivez la réaction (hémovigilance).');
    const volumeMl = input.volumeMl == null ? null : Math.round(Number(input.volumeMl));
    if (volumeMl != null && (!Number.isFinite(volumeMl) || volumeMl < 0 || volumeMl > 2000)) throw new BadRequestException('Volume invalide.');
    const updated = await this.prisma.transfusion.update({ where: { id }, data: { status: reaction === 'AUCUNE' ? 'DONE' : 'REACTION', endedAt: new Date(), endedById: actor.id, volumeMl, reaction, reactionDetails: details } });
    await this.prisma.auditTrail.create({ data: { actorId: actor.id, entity: 'Transfusion', entityId: id, action: 'UPDATE', after: { event: 'ENDED', reaction, volumeMl } } });
    return updated;
  }
}
