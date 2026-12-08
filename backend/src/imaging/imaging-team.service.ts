import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ClinicContextService } from '../core/clinic-context.service';
import { PrismaService } from '../prisma/prisma.service';

const DAY = 86_400_000;
const OPEN = ['REQUESTED', 'SCHEDULED', 'IN_PROGRESS'] as const;

/**
 * The radiology team, as for the laboratory: the radiologist in charge sees
 * the technicians' activity, assigns the exams waiting in the queue, and
 * alone validates the interpretation.
 */
@Injectable()
export class ImagingTeamService {
  constructor(private readonly prisma: PrismaService, private readonly clinicContext: ClinicContextService) {}

  private async radiologist(actorId?: string) {
    const actor = await this.clinicContext.requireOperationalActor({ userId: actorId });
    if (actor.primaryRole !== 'RADIOLOGIST') throw new ForbiddenException('La gestion des techniciens revient au radiologue responsable.');
    return actor;
  }

  async technicians(actorId?: string, now = new Date()) {
    const actor = await this.radiologist(actorId);
    const since = new Date(now.getTime() - 30 * DAY);
    const startOfDay = new Date(now);
    startOfDay.setHours(0, 0, 0, 0);
    const [technicians, requests, unassigned] = await Promise.all([
      this.prisma.user.findMany({
        where: { clinicId: actor.clinicId, primaryRole: 'RADIOLOGY_TECHNICIAN', deletedAt: null },
        select: { id: true, displayName: true, firstName: true, lastName: true, status: true, lastLoginAt: true },
        orderBy: { lastName: 'asc' },
      }),
      this.prisma.imagingRequest.findMany({
        where: { clinicId: actor.clinicId, deletedAt: null, technicianId: { not: null }, OR: [{ status: { in: [...OPEN] } }, { updatedAt: { gte: since } }] },
        select: { technicianId: true, status: true, createdAt: true, completedAt: true, urgency: true },
      }),
      this.prisma.imagingRequest.findMany({
        where: { clinicId: actor.clinicId, deletedAt: null, technicianId: null, status: { in: ['REQUESTED', 'SCHEDULED'] } },
        select: { id: true, bodyPart: true, modality: true, urgency: true, status: true, createdAt: true, patient: { select: { firstName: true, lastName: true } } },
        orderBy: { createdAt: 'asc' }, take: 100,
      }),
    ]);
    return {
      technicians: technicians.map((user) => {
        const own = requests.filter((row) => row.technicianId === user.id);
        const done = own.filter((row) => row.completedAt && row.completedAt >= since);
        const minutes = done.map((row) => (row.completedAt!.getTime() - row.createdAt.getTime()) / 60_000).filter((value) => value >= 0);
        return {
          id: user.id, name: user.displayName || `${user.firstName} ${user.lastName}`, status: user.status, lastLoginAt: user.lastLoginAt,
          inProgress: own.filter((row) => OPEN.includes(row.status as (typeof OPEN)[number])).length,
          urgentInProgress: own.filter((row) => OPEN.includes(row.status as (typeof OPEN)[number]) && row.urgency && row.urgency !== 'ROUTINE').length,
          doneToday: done.filter((row) => row.completedAt! >= startOfDay).length,
          done30Days: done.length,
          averageMinutes: minutes.length ? Math.round(minutes.reduce((sum, value) => sum + value, 0) / minutes.length) : null,
        };
      }),
      unassigned: unassigned.map((row) => ({ ...row, patient: `${row.patient.firstName} ${row.patient.lastName}` })),
    };
  }

  /** Gives a waiting exam to a technician (or takes it back with null). */
  async assign(requestId: string, technicianId: string | null, actorId?: string) {
    const actor = await this.radiologist(actorId);
    const request = await this.prisma.imagingRequest.findFirst({ where: { id: requestId, clinicId: actor.clinicId, deletedAt: null }, select: { id: true, status: true } });
    if (!request) throw new NotFoundException("Demande d'imagerie introuvable dans votre établissement.");
    if (['COMPLETED', 'VERIFIED', 'CANCELLED'].includes(request.status)) throw new BadRequestException('Cet examen est déjà terminé.');
    if (technicianId) {
      const technician = await this.prisma.user.findFirst({ where: { id: technicianId, clinicId: actor.clinicId, primaryRole: 'RADIOLOGY_TECHNICIAN', status: 'ACTIVE', deletedAt: null }, select: { id: true } });
      if (!technician) throw new BadRequestException('Technicien de radiologie introuvable ou inactif.');
    }
    const updated = await this.prisma.imagingRequest.update({ where: { id: request.id }, data: { technicianId } });
    await this.prisma.auditTrail.create({ data: { actorId: actor.id, entity: 'ImagingRequest', entityId: request.id, action: 'UPDATE', after: { event: 'TECHNICIAN_ASSIGNED', technicianId } } });
    if (technicianId) {
      await this.prisma.notification.create({ data: { recipientId: technicianId, title: 'Examen d’imagerie attribué', message: 'Le radiologue vous a attribué un examen de la file d’attente.', type: 'SYSTEM', relatedEntity: 'imaging-request', relatedId: request.id } }).catch(() => undefined);
    }
    return updated;
  }
}
