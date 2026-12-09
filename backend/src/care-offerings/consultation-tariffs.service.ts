import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { RoleSlug, ServiceCategory } from '@prisma/client';
import { AntenatalPricing, FREE_ANTENATAL, normalizeAntenatalPricing } from '../antenatal/antenatal-pricing';
import { AuthenticatedActor, ClinicContextService, OperationalClinicActor } from '../core/clinic-context.service';
import { FichePolicy, NO_FICHE_POLICY, normalizeFichePolicy } from '../patients/admission-fiche';
import { PrismaService } from '../prisma/prisma.service';

/**
 * The three consultations of the establishment: general, specialist (both
 * billed by the reception on the admission form) and the antenatal
 * consultation (CPN) for women, free or paying as the establishment decides.
 */
const CONSULTATIONS = {
  general: { name: 'Consultation générale - Réception', labels: ['consultation generale - reception', 'consultation générale - réception'] },
  special: { name: 'Consultation spécialiste - Réception', labels: ['consultation specialiste - reception', 'consultation spécialiste - réception'] },
} as const;
type Kind = keyof typeof CONSULTATIONS;

const MANAGERS: RoleSlug[] = [RoleSlug.ADMIN, RoleSlug.SUPER_ADMIN];
const READERS: RoleSlug[] = [...MANAGERS, RoleSlug.RECEPTIONIST, RoleSlug.CASHIER, RoleSlug.FINANCE, RoleSlug.MEDICAL_DIRECTOR];

export type ConsultationTariffsInput = { general?: number | null; special?: number | null; antenatal?: { mode?: string; amount?: number | null }; fiche?: { validityDays?: number | null; returningDiscountPercent?: number | null } };

@Injectable()
export class ConsultationTariffsService {
  constructor(private readonly prisma: PrismaService, private readonly clinicContext: ClinicContextService) {}

  private has(actor: OperationalClinicActor, roles: RoleSlug[]) {
    return roles.some((role) => actor.primaryRole === role || actor.roles.includes(role));
  }

  private findService(clinicId: string, kind: Kind) {
    return this.prisma.service.findFirst({
      where: { clinicId, OR: CONSULTATIONS[kind].labels.map((name) => ({ name: { equals: name, mode: 'insensitive' as const } })) },
      orderBy: { active: 'desc' },
      select: { id: true, active: true, tarifs: { where: { actif: true }, orderBy: { dateDebut: 'desc' }, take: 1, select: { prix: true, dateDebut: true } } },
    });
  }

  private async view(clinicId: string) {
    const [general, special, antenatal, fiche] = await Promise.all([
      this.findService(clinicId, 'general'),
      this.findService(clinicId, 'special'),
      this.prisma.antenatalPricing.findUnique({ where: { clinicId }, select: { mode: true, amount: true, updatedAt: true } }),
      this.prisma.admissionFichePolicy.findUnique({ where: { clinicId }, select: { validityDays: true, returningDiscountPercent: true } }),
    ]);
    const price = (service: Awaited<ReturnType<ConsultationTariffsService['findService']>>) => {
      const tarif = service?.active ? service.tarifs[0] : undefined;
      return { price: tarif ? Number(tarif.prix) : null, since: tarif?.dateDebut ?? null };
    };
    const pricing: AntenatalPricing = antenatal ? { mode: antenatal.mode, amount: Number(antenatal.amount) } : FREE_ANTENATAL;
    const fichePolicy: FichePolicy = fiche ?? NO_FICHE_POLICY;
    return { general: price(general), special: price(special), antenatal: { ...pricing, updatedAt: antenatal?.updatedAt ?? null }, fiche: fichePolicy };
  }

  async get(actorInput?: AuthenticatedActor) {
    const actor = await this.clinicContext.requireOperationalActor(actorInput);
    if (!this.has(actor, READERS)) throw new ForbiddenException('Accès réservé.');
    return this.view(actor.clinicId);
  }

  /** New prices apply from now; the previous price stays in the history. */
  async set(input: ConsultationTariffsInput, actorInput?: AuthenticatedActor) {
    const actor = await this.clinicContext.requireOperationalActor(actorInput);
    if (!this.has(actor, MANAGERS)) throw new ForbiddenException('Seule l’administration fixe le prix des consultations.');
    const consultations = (['general', 'special'] as Kind[]).filter((kind) => input[kind] !== undefined && input[kind] !== null);
    for (const kind of consultations) {
      const value = Number(input[kind]);
      if (!Number.isFinite(value) || value <= 0 || value > 100_000_000) throw new BadRequestException('Le prix d’une consultation doit être un montant positif en CDF.');
    }
    let antenatal: AntenatalPricing | null = null;
    if (input.antenatal) {
      try { antenatal = normalizeAntenatalPricing(input.antenatal.mode, input.antenatal.amount); } catch (error) {
        throw new BadRequestException(error instanceof Error ? error.message : 'Tarif CPN invalide.');
      }
    }
    let fiche: FichePolicy | null = null;
    if (input.fiche) {
      try { fiche = normalizeFichePolicy(input.fiche.validityDays, input.fiche.returningDiscountPercent); } catch (error) {
        throw new BadRequestException(error instanceof Error ? error.message : 'Règle de la fiche invalide.');
      }
    }
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      for (const kind of consultations) {
        const amount = Math.round(Number(input[kind]) * 100) / 100;
        const existing = await tx.service.findFirst({
          where: { clinicId: actor.clinicId, OR: CONSULTATIONS[kind].labels.map((name) => ({ name: { equals: name, mode: 'insensitive' as const } })) },
          orderBy: { active: 'desc' },
          select: { id: true, active: true, tarifs: { where: { actif: true }, orderBy: { dateDebut: 'desc' }, take: 1, select: { prix: true } } },
        });
        const service = existing
          ? (existing.active ? existing : await tx.service.update({ where: { id: existing.id }, data: { active: true }, select: { id: true } }))
          : await tx.service.create({ data: { clinicId: actor.clinicId, name: CONSULTATIONS[kind].name, description: 'Fiche de consultation facturée à la réception', category: ServiceCategory.CONSULTATION, active: true }, select: { id: true } });
        const current = existing?.active && existing.tarifs[0] ? Number(existing.tarifs[0].prix) : null;
        if (current === amount) continue;
        await tx.serviceTarif.updateMany({ where: { serviceId: service.id, actif: true }, data: { actif: false, dateFin: now } });
        await tx.serviceTarif.create({ data: { serviceId: service.id, prix: amount, dateDebut: now, actif: true } });
      }
      if (fiche) {
        await tx.admissionFichePolicy.upsert({ where: { clinicId: actor.clinicId }, update: { ...fiche, updatedById: actor.id }, create: { clinicId: actor.clinicId, ...fiche, updatedById: actor.id } });
      }
      if (antenatal) {
        await tx.antenatalPricing.upsert({
          where: { clinicId: actor.clinicId },
          update: { mode: antenatal.mode, amount: antenatal.amount, updatedById: actor.id },
          create: { clinicId: actor.clinicId, mode: antenatal.mode, amount: antenatal.amount, updatedById: actor.id },
        });
      }
    });
    return this.view(actor.clinicId);
  }
}
