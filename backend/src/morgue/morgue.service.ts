import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { RoleSlug } from '@prisma/client';
import { AuthenticatedActor, ClinicContextService } from '../core/clinic-context.service';
import { PrismaService } from '../prisma/prisma.service';
import { morgueDays, morgueFee } from './morgue-rules';

const MORGUE_STAFF: RoleSlug[] = [RoleSlug.NURSE, RoleSlug.ADMIN, RoleSlug.SUPER_ADMIN, RoleSlug.RECEPTIONIST, RoleSlug.MEDICAL_DIRECTOR];
const READERS: RoleSlug[] = [...MORGUE_STAFF, RoleSlug.PHYSICIAN, RoleSlug.CASHIER, RoleSlug.FINANCE];
const text = (value: unknown, max = 500) => (typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null);

/**
 * Morgue: a body is received only after the death has been declared, released
 * to the family only once the death is medically certified. Every step is
 * attributed and audited; the fees follow the establishment's policy.
 */
@Injectable()
export class MorgueService {
  constructor(private readonly prisma: PrismaService, private readonly clinicContext: ClinicContextService) {}

  private async actor(input: AuthenticatedActor | undefined, roles: RoleSlug[], message: string) {
    const actor = await this.clinicContext.requireOperationalActor(input);
    if (!roles.some((role) => actor.primaryRole === role || actor.roles.includes(role))) throw new ForbiddenException(message);
    return actor;
  }

  async overview(actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, READERS, 'Réservé au personnel de l’établissement.');
    const [inMorgue, released, awaiting, policy] = await Promise.all([
      this.prisma.morgueStay.findMany({ where: { clinicId: actor.clinicId, status: 'IN_MORGUE' }, orderBy: { receivedAt: 'asc' }, include: { patient: { select: { id: true, firstName: true, lastName: true, middleName: true, gender: true, dateOfBirth: true } } } }),
      this.prisma.morgueStay.findMany({ where: { clinicId: actor.clinicId, status: 'RELEASED', releasedAt: { gte: new Date(Date.now() - 90 * 86_400_000) } }, orderBy: { releasedAt: 'desc' }, take: 100, include: { patient: { select: { id: true, firstName: true, lastName: true } } } }),
      // Deaths declared or certified whose body is not (yet) at the morgue.
      this.prisma.patientDeathRecord.findMany({
        where: { clinicId: actor.clinicId, reportedAt: { gte: new Date(Date.now() - 30 * 86_400_000) }, patient: { morgueStays: { none: {} } } },
        orderBy: { reportedAt: 'desc' }, take: 50,
        select: { id: true, status: true, occurredAt: true, certificateNumber: true, patient: { select: { id: true, firstName: true, lastName: true } } },
      }),
      this.prisma.morguePolicy.findUnique({ where: { clinicId: actor.clinicId } }),
    ]);
    const records = await this.prisma.patientDeathRecord.findMany({ where: { clinicId: actor.clinicId, patientId: { in: inMorgue.map((row) => row.patientId) } }, select: { patientId: true, status: true, certificateNumber: true, occurredAt: true, causeOfDeath: true } });
    return {
      policy: { dailyRate: Number(policy?.dailyRate ?? 0), freeDays: policy?.freeDays ?? 0 },
      inMorgue: inMorgue.map((row) => ({ ...row, death: records.find((record) => record.patientId === row.patientId) ?? null, days: morgueDays(row.receivedAt, new Date()) })),
      released, awaiting,
    };
  }

  async setPolicy(input: { dailyRate?: number; freeDays?: number }, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, [RoleSlug.ADMIN, RoleSlug.SUPER_ADMIN], 'Les frais de morgue sont fixés par l’administration.');
    const dailyRate = Number(input.dailyRate ?? 0);
    const freeDays = Math.round(Number(input.freeDays ?? 0));
    if (!Number.isFinite(dailyRate) || dailyRate < 0 || !Number.isInteger(freeDays) || freeDays < 0 || freeDays > 30) throw new BadRequestException('Tarif ou jours gratuits invalides.');
    return this.prisma.morguePolicy.upsert({ where: { clinicId: actor.clinicId }, create: { clinicId: actor.clinicId, dailyRate, freeDays, updatedById: actor.id }, update: { dailyRate, freeDays, updatedById: actor.id } });
  }

  async receive(input: { patientId?: string; compartment?: string; conservation?: string; belongings?: string; notes?: string }, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, MORGUE_STAFF, 'Réception à la morgue réservée au personnel désigné.');
    const patientId = String(input.patientId ?? '');
    const death = await this.prisma.patientDeathRecord.findFirst({ where: { patientId, clinicId: actor.clinicId }, orderBy: { reportedAt: 'desc' }, select: { id: true } });
    if (!death) throw new BadRequestException('Le décès doit d’abord être déclaré ou certifié par un médecin.');
    if (await this.prisma.morgueStay.findFirst({ where: { patientId, status: 'IN_MORGUE' }, select: { id: true } })) throw new ConflictException('Ce corps est déjà enregistré à la morgue.');
    const stay = await this.prisma.morgueStay.create({
      data: { clinicId: actor.clinicId, patientId, deathRecordId: death.id, receivedById: actor.id, compartment: text(input.compartment, 40), conservation: text(input.conservation, 80), belongings: text(input.belongings, 2000), notes: text(input.notes, 2000) },
    });
    await this.prisma.auditTrail.create({ data: { actorId: actor.id, entity: 'MorgueStay', entityId: stay.id, action: 'CREATE', after: { event: 'BODY_RECEIVED', patientId, compartment: stay.compartment } } });
    return stay;
  }

  /** Release to the family: certified death, identified recipient, fees invoiced per the policy. */
  async release(stayId: string, input: { releasedToName?: string; releasedToRelation?: string; releasedToDocument?: string; funeralHome?: string; notes?: string }, actorInput?: AuthenticatedActor, now = new Date()) {
    const actor = await this.actor(actorInput, MORGUE_STAFF, 'Remise du corps réservée au personnel désigné.');
    const stay = await this.prisma.morgueStay.findFirst({ where: { id: stayId, clinicId: actor.clinicId } });
    if (!stay) throw new NotFoundException('Séjour à la morgue introuvable.');
    if (stay.status !== 'IN_MORGUE') throw new ConflictException('Ce corps a déjà été remis.');
    const certified = await this.prisma.patientDeathRecord.findFirst({ where: { patientId: stay.patientId, clinicId: actor.clinicId, status: 'CERTIFIED' }, select: { id: true } });
    if (!certified) throw new BadRequestException('Le certificat médical de décès est requis avant la remise du corps.');
    const name = text(input.releasedToName, 160);
    const relation = text(input.releasedToRelation, 80);
    if (!name || !relation) throw new BadRequestException('Indiquez la personne qui reçoit le corps et son lien avec le défunt.');
    const policy = await this.prisma.morguePolicy.findUnique({ where: { clinicId: actor.clinicId } });
    const days = morgueDays(stay.receivedAt, now);
    const fee = morgueFee(days, Number(policy?.dailyRate ?? 0), policy?.freeDays ?? 0);
    return this.prisma.$transaction(async (tx) => {
      const invoice = fee > 0
        ? await tx.invoice.create({ data: { clinicId: actor.clinicId, patientId: stay.patientId, issuedById: actor.id, type: 'SERVICE', status: 'PENDING', totalAmount: fee, balanceDue: fee, remarks: `Morgue:${stay.id} — conservation ${days} jour(s)` } })
        : null;
      const released = await tx.morgueStay.update({
        where: { id: stay.id },
        data: { status: 'RELEASED', releasedAt: now, releasedById: actor.id, releasedToName: name, releasedToRelation: relation, releasedToDocument: text(input.releasedToDocument, 80), funeralHome: text(input.funeralHome, 160), releaseNotes: text(input.notes, 2000), invoiceId: invoice?.id ?? null },
      });
      await tx.auditTrail.create({ data: { actorId: actor.id, entity: 'MorgueStay', entityId: stay.id, action: 'UPDATE', after: { event: 'BODY_RELEASED', releasedTo: name, relation, days, fee } } });
      return { ...released, days, fee };
    });
  }
}
