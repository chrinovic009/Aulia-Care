import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AppointmentStatus, RoleSlug } from '@prisma/client';
import { AuthenticatedActor, ClinicContextService } from '../core/clinic-context.service';
import { PrismaService } from '../prisma/prisma.service';

const PHYSICIANS: RoleSlug[] = [RoleSlug.PHYSICIAN, RoleSlug.SURGEON, RoleSlug.ANESTHESIOLOGIST, RoleSlug.MEDICAL_DIRECTOR, RoleSlug.MIDWIFE];
const MINUTE = 60_000;

export type PhysicianAppointmentInput = { patientId?: string; scheduledAt?: string; durationMinutes?: number; reason?: string };

const APPOINTMENT_VIEW = {
  patient: { select: { id: true, firstName: true, middleName: true, lastName: true, phone: true } },
  physician: { select: { id: true, firstName: true, lastName: true, displayName: true } },
} as const;

/**
 * A physician books an appointment with a patient (a follow-up, a check-up
 * result): it is confirmed at once, shows in the reception's appointments
 * and in the patient's portal. A patient's own request still goes through
 * the reception, which confirms it.
 */
@Injectable()
export class PhysicianAppointmentsService {
  constructor(private readonly prisma: PrismaService, private readonly clinicContext: ClinicContextService) {}

  private async physician(actorInput?: AuthenticatedActor) {
    const actor = await this.clinicContext.requireOperationalActor(actorInput);
    if (!PHYSICIANS.some((role) => actor.primaryRole === role || actor.roles.includes(role))) {
      throw new ForbiddenException('Seul un médecin prend un rendez-vous avec un patient depuis son espace.');
    }
    return actor;
  }

  async create(input: PhysicianAppointmentInput, actorInput?: AuthenticatedActor) {
    const actor = await this.physician(actorInput);
    const patient = await this.prisma.patient.findFirst({ where: { id: String(input.patientId ?? ''), clinicId: actor.clinicId, deletedAt: null }, select: { id: true, firstName: true, lastName: true } });
    if (!patient) throw new NotFoundException('Patient introuvable dans cet établissement.');
    const scheduledAt = new Date(String(input.scheduledAt ?? ''));
    const now = Date.now();
    if (Number.isNaN(scheduledAt.getTime()) || scheduledAt.getTime() < now - 5 * MINUTE) throw new BadRequestException('Choisissez une date et une heure à venir.');
    if (scheduledAt.getTime() > now + 366 * 24 * 60 * MINUTE) throw new BadRequestException('Un rendez-vous se prend au plus un an à l’avance.');
    const duration = Number(input.durationMinutes ?? 30);
    if (!Number.isInteger(duration) || duration < 10 || duration > 240) throw new BadRequestException('La durée va de 10 minutes à 4 heures.');
    const reason = String(input.reason ?? '').trim().slice(0, 300) || 'Rendez-vous de suivi';
    const end = new Date(scheduledAt.getTime() + duration * MINUTE);

    return this.prisma.$transaction(async (tx) => {
      // Two appointments of the same physician never overlap.
      const sameDay = await tx.appointment.findMany({
        where: {
          clinicId: actor.clinicId, physicianId: actor.id, deletedAt: null,
          status: { notIn: [AppointmentStatus.CANCELLED, AppointmentStatus.NO_SHOW] },
          scheduledAt: { gte: new Date(scheduledAt.getTime() - 4 * 60 * MINUTE), lt: end },
        },
        select: { scheduledAt: true, durationMinutes: true },
      });
      if (sameDay.some((item) => item.scheduledAt.getTime() + item.durationMinutes * MINUTE > scheduledAt.getTime())) {
        throw new ConflictException('Vous avez déjà un rendez-vous sur ce créneau.');
      }
      const appointment = await tx.appointment.create({
        data: { clinicId: actor.clinicId, patientId: patient.id, requestedById: actor.id, physicianId: actor.id, scheduledAt, durationMinutes: duration, reason, status: AppointmentStatus.CONFIRMED },
        include: APPOINTMENT_VIEW,
      });
      const when = scheduledAt.toLocaleString('fr-FR', { timeZone: 'Africa/Lubumbashi', dateStyle: 'full', timeStyle: 'short' });
      await tx.notification.create({
        data: { patientId: patient.id, authorId: actor.id, type: 'REMINDER', priority: 'MEDIUM', title: 'Rendez-vous avec votre médecin', message: `Rendez-vous le ${when} : ${reason}.`, relatedEntity: 'Appointment', relatedId: appointment.id },
      });
      return appointment;
    });
  }

  /** The physician's appointments: from yesterday on, in order. */
  async mine(actorInput?: AuthenticatedActor) {
    const actor = await this.physician(actorInput);
    return this.prisma.appointment.findMany({
      where: { clinicId: actor.clinicId, physicianId: actor.id, deletedAt: null, scheduledAt: { gte: new Date(Date.now() - 24 * 60 * MINUTE) } },
      orderBy: { scheduledAt: 'asc' },
      take: 200,
      include: APPOINTMENT_VIEW,
    });
  }

  /** The physician cancels one of the appointments he or she booked. */
  async cancel(id: string, reason: string | undefined, actorInput?: AuthenticatedActor) {
    const actor = await this.physician(actorInput);
    const appointment = await this.prisma.appointment.findFirst({ where: { id, clinicId: actor.clinicId, physicianId: actor.id, deletedAt: null }, select: { id: true, status: true, patientId: true } });
    if (!appointment) throw new NotFoundException('Rendez-vous introuvable.');
    if (([AppointmentStatus.COMPLETED, AppointmentStatus.CANCELLED] as AppointmentStatus[]).includes(appointment.status)) throw new BadRequestException('Ce rendez-vous est déjà terminé ou annulé.');
    const text = String(reason ?? '').trim().slice(0, 300) || 'Annulé par le médecin';
    return this.prisma.appointment.update({
      where: { id: appointment.id },
      data: { status: AppointmentStatus.CANCELLED, statusReason: text, cancelledAt: new Date(), cancelledById: actor.id },
      include: APPOINTMENT_VIEW,
    });
  }
}
