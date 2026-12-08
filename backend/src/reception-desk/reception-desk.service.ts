import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, RoleSlug } from '@prisma/client';
import { AuthenticatedActor, ClinicContextService } from '../core/clinic-context.service';
import { PrismaService } from '../prisma/prisma.service';
import { isQueueService, localDay, QUEUE_SERVICES, ticketLabel } from './queue-rules';

const DESK: RoleSlug[] = [RoleSlug.RECEPTIONIST, RoleSlug.NURSE, RoleSlug.MIDWIFE, RoleSlug.ADMIN, RoleSlug.SUPER_ADMIN];
const CALLERS: RoleSlug[] = [...DESK, RoleSlug.CASHIER, RoleSlug.PHYSICIAN, RoleSlug.SURGEON, RoleSlug.LAB_TECHNICIAN, RoleSlug.LAB_MANAGER, RoleSlug.RADIOLOGY_TECHNICIAN, RoleSlug.RADIOLOGIST, RoleSlug.PHARMACIST];
const MAX_COMPANIONS = 2;
const text = (value: unknown, max = 200) => (typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null);

/**
 * Reception desk: call tickets with a waiting-room display, identification
 * bracelet data, and companions (accompagnants) of hospitalised patients.
 */
@Injectable()
export class ReceptionDeskService {
  constructor(private readonly prisma: PrismaService, private readonly clinicContext: ClinicContextService) {}

  private async actor(input: AuthenticatedActor | undefined, roles: RoleSlug[]) {
    const actor = await this.clinicContext.requireOperationalActor(input);
    if (!roles.some((role) => actor.primaryRole === role || actor.roles.includes(role))) throw new ForbiddenException('Action réservée au personnel concerné.');
    return actor;
  }

  private async today(clinicId: string) {
    const clinic = await this.prisma.clinic.findUnique({ where: { id: clinicId }, select: { timezone: true } });
    return new Date(`${localDay(new Date(), clinic?.timezone ?? 'Africa/Lubumbashi')}T00:00:00Z`);
  }

  async issue(input: { service?: string; patientId?: string; priority?: boolean }, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, DESK);
    if (!isQueueService(input.service)) throw new BadRequestException('Service inconnu.');
    const service = input.service;
    const patientId = text(input.patientId, 64);
    if (patientId && !(await this.prisma.patient.findFirst({ where: { id: patientId, clinicId: actor.clinicId }, select: { id: true } }))) throw new BadRequestException('Patient introuvable.');
    const day = await this.today(actor.clinicId);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const last = await this.prisma.queueTicket.findFirst({ where: { clinicId: actor.clinicId, day, service }, orderBy: { number: 'desc' }, select: { number: true } });
      const number = (last?.number ?? 0) + 1;
      try {
        return await this.prisma.queueTicket.create({ data: { clinicId: actor.clinicId, day, service, number, label: ticketLabel(service, number), patientId, priority: Boolean(input.priority), issuedById: actor.id } });
      } catch (error) {
        if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) throw error;
      }
    }
    throw new ConflictException('Distribution simultanée : réessayez.');
  }

  /** Calls the next ticket of a service (priority first), atomically: two counters never call the same ticket. */
  async callNext(input: { service?: string; counter?: string }, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, CALLERS);
    if (!isQueueService(input.service)) throw new BadRequestException('Service inconnu.');
    const counter = text(input.counter, 40);
    if (!counter) throw new BadRequestException('Indiquez le guichet ou la salle d’appel.');
    const day = await this.today(actor.clinicId);
    const rows = await this.prisma.$queryRaw<Array<{ id: string }>>`
      UPDATE "QueueTicket" SET "status" = 'CALLED', "calledAt" = now(), "calledById" = ${actor.id}, "counter" = ${counter}
      WHERE "id" = (SELECT "id" FROM "QueueTicket" WHERE "clinicId" = ${actor.clinicId} AND "day" = ${day.toISOString().slice(0, 10)}::date AND "service" = ${input.service} AND "status" = 'WAITING'
                    ORDER BY "priority" DESC, "number" ASC LIMIT 1 FOR UPDATE SKIP LOCKED)
      RETURNING "id"`;
    if (!rows.length) return null;
    return this.prisma.queueTicket.findUnique({ where: { id: rows[0].id }, include: { patient: { select: { firstName: true, lastName: true } } } });
  }

  async recall(id: string, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, CALLERS);
    const ticket = await this.prisma.queueTicket.findFirst({ where: { id, clinicId: actor.clinicId } });
    if (!ticket) throw new NotFoundException('Ticket introuvable.');
    if (ticket.status !== 'CALLED') throw new ConflictException('Seul un ticket appelé peut être rappelé.');
    return this.prisma.queueTicket.update({ where: { id }, data: { calledAt: new Date() } });
  }

  async close(id: string, status: string | undefined, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, CALLERS);
    if (status !== 'SERVED' && status !== 'NO_SHOW') throw new BadRequestException('Statut : SERVED ou NO_SHOW.');
    const ticket = await this.prisma.queueTicket.findFirst({ where: { id, clinicId: actor.clinicId } });
    if (!ticket) throw new NotFoundException('Ticket introuvable.');
    if (ticket.status === 'SERVED' || ticket.status === 'NO_SHOW') throw new ConflictException('Ticket déjà clôturé.');
    return this.prisma.queueTicket.update({ where: { id }, data: { status, closedAt: new Date() } });
  }

  /** What the waiting-room screen shows: latest calls and waiting counts, without patient names. */
  async display(actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, CALLERS);
    const day = await this.today(actor.clinicId);
    const [called, waiting] = await Promise.all([
      this.prisma.queueTicket.findMany({ where: { clinicId: actor.clinicId, day, status: 'CALLED' }, orderBy: { calledAt: 'desc' }, take: 8, select: { id: true, label: true, service: true, counter: true, calledAt: true } }),
      this.prisma.queueTicket.groupBy({ by: ['service'], where: { clinicId: actor.clinicId, day, status: 'WAITING' }, _count: { _all: true } }),
    ]);
    return {
      called: called.map((row) => ({ ...row, serviceLabel: QUEUE_SERVICES[row.service]?.label ?? row.service })),
      waiting: Object.keys(QUEUE_SERVICES).map((service) => ({ service, label: QUEUE_SERVICES[service].label, count: waiting.find((row) => row.service === service)?._count._all ?? 0 })),
      services: QUEUE_SERVICES,
    };
  }

  async tickets(service: string | undefined, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, CALLERS);
    const day = await this.today(actor.clinicId);
    return this.prisma.queueTicket.findMany({ where: { clinicId: actor.clinicId, day, ...(isQueueService(service) ? { service } : {}) }, orderBy: [{ status: 'asc' }, { number: 'asc' }], include: { patient: { select: { firstName: true, lastName: true } } } });
  }

  /** Data printed on the identification bracelet. */
  async bracelet(patientId: string, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, DESK);
    const patient = await this.prisma.patient.findFirst({ where: { id: patientId, clinicId: actor.clinicId }, select: { id: true, firstName: true, lastName: true, middleName: true, gender: true, dateOfBirth: true, bloodType: true, externalId: true } });
    if (!patient) throw new NotFoundException('Patient introuvable.');
    const allergies = await this.prisma.allergy.findMany({ where: { patientId, resolved: false }, select: { substance: true } });
    await this.prisma.auditTrail.create({ data: { actorId: actor.id, entity: 'Patient', entityId: patientId, action: 'UPDATE', after: { event: 'BRACELET_PRINTED' } } });
    return { ...patient, code: (patient.externalId ?? patient.id.replace(/-/g, '').slice(0, 12)).toUpperCase(), allergies: allergies.map((row) => row.substance) };
  }

  async companions(patientId: string | undefined, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, [...DESK, RoleSlug.PHYSICIAN]);
    return this.prisma.patientCompanion.findMany({ where: { clinicId: actor.clinicId, ...(patientId ? { patientId } : { endAt: null }) }, orderBy: { startAt: 'desc' }, take: 300, include: { patient: { select: { id: true, firstName: true, lastName: true } } } });
  }

  async addCompanion(input: { patientId?: string; fullName?: string; relation?: string; phone?: string; idDocument?: string; overnight?: boolean }, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, DESK);
    const fullName = text(input.fullName, 160); const relation = text(input.relation, 60);
    if (!fullName || !relation) throw new BadRequestException('Nom et lien de parenté de l’accompagnant requis.');
    const patientId = String(input.patientId ?? '');
    const stay = await this.prisma.hospitalization.findFirst({ where: { patientId, clinicId: actor.clinicId, deletedAt: null, status: { in: ['ADMITTED', 'TRANSFERRED'] } }, select: { id: true } });
    if (!stay) throw new BadRequestException('Un accompagnant est enregistré pour un patient hospitalisé.');
    const active = await this.prisma.patientCompanion.count({ where: { clinicId: actor.clinicId, patientId, endAt: null } });
    if (active >= MAX_COMPANIONS) throw new ConflictException(`Au plus ${MAX_COMPANIONS} accompagnants à la fois.`);
    if (input.overnight && (await this.prisma.patientCompanion.count({ where: { clinicId: actor.clinicId, patientId, endAt: null, overnight: true } }))) throw new ConflictException('Un seul accompagnant de nuit.');
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const badgeNumber = `ACC-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
      try {
        return await this.prisma.patientCompanion.create({ data: { clinicId: actor.clinicId, patientId, hospitalizationId: stay.id, fullName, relation, phone: text(input.phone, 30), idDocument: text(input.idDocument, 80), badgeNumber, overnight: Boolean(input.overnight), recordedById: actor.id } });
      } catch (error) {
        if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) throw error;
      }
    }
    throw new ConflictException('Badge non attribué : réessayez.');
  }

  async endCompanion(id: string, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, DESK);
    const row = await this.prisma.patientCompanion.findFirst({ where: { id, clinicId: actor.clinicId } });
    if (!row) throw new NotFoundException('Accompagnant introuvable.');
    if (row.endAt) throw new ConflictException('Badge déjà restitué.');
    return this.prisma.patientCompanion.update({ where: { id }, data: { endAt: new Date() } });
  }
}
