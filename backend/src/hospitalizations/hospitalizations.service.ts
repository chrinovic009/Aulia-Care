import { BadRequestException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import {
  HospitalizationStatus,
  PatientWorkflowStatus,
  Prisma,
  RoleSlug,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PUBLIC_USER_SELECT } from '../core/public-user-select';
import { CreateHospitalizationDto } from './dto/create-hospitalization.dto';
import { UpdateHospitalizationDto } from './dto/update-hospitalization.dto';
import { NotificationsService } from '../notifications/notifications.service';
import { CreateNursingCareTaskDto } from './dto/create-nursing-care-task.dto';
import { UpdateNursingCareTaskDto } from './dto/update-nursing-care-task.dto';
import { RecordMedicationAdministrationDto } from './dto/record-medication-administration.dto';
import { AuthenticatedActor, ClinicContextService } from '../core/clinic-context.service';
import { NurseSchedulingService } from './nurse-scheduling.service';
import { BedAssignmentService } from './bed-assignment.service';
import { PatientWorkflowService } from '../core/patient-workflow.service';
import { resolveRecordedTime } from '../core/offline-time';
import { CareRoundsService } from '../care-rounds/care-rounds.service';
import { StayBillingService } from './stay-billing.service';
import { InpatientCareService } from '../inpatient-care/inpatient-care.service';

interface NurseAssignmentAccessRecord {
  nurseId: string;
  releasedAt: Date | null;
}

interface NurseAccessHospitalization {
  id: string;
  patientId: string;
  serviceUnitId: string | null;
  nurseInChargeId: string | null;
  patient?: { clinicId?: string | null } | null;
  nurseAssignments?: NurseAssignmentAccessRecord[];
}

@Injectable()
export class HospitalizationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly clinicContext: ClinicContextService,
    private readonly nurseScheduling: NurseSchedulingService,
    private readonly bedAssignments: BedAssignmentService,
    private readonly patientWorkflow: PatientWorkflowService,
    @Optional() private readonly stayBilling?: StayBillingService,
    @Optional() private readonly careRounds?: CareRoundsService,
    @Optional() private readonly inpatientCare?: InpatientCareService,
  ) {}

  /**
   * Staff notification about a stay. Addressed to named staff only: a row
   * without recipient is kept for the stay timeline but never pushed (a
   * nursing problem must not reach the patient's portal).
   */
  private async notifyStay(stayId: string, title: string, message: string, priority: 'MEDIUM' | 'HIGH', recipients: Array<string | null | undefined>) {
    const targets = [...new Set(recipients.filter((id): id is string => Boolean(id)))];
    for (const recipientId of targets.length ? targets : [null]) {
      try {
        await this.notifications.createAndEmit({ recipientId, title, message, relatedEntity: 'hospitalization', relatedId: stayId, type: 'SYSTEM', priority });
      } catch {
        // The stay record is durable; notification delivery is best-effort.
      }
    }
  }

  private hospitalizationInclude = {
    patient: true,
    ServiceUnit: { include: { department: true } },
    bed: { include: { room: { include: { serviceUnit: true } } } },
    physician: { select: PUBLIC_USER_SELECT },
    nurseInCharge: { select: PUBLIC_USER_SELECT },
    nurseAssignments: { include: { nurse: { select: PUBLIC_USER_SELECT } } },
    Consultation: {
      include: {
        provider: { select: PUBLIC_USER_SELECT },
        prescriptions: { include: { lineItems: { include: { medication: true } } } },
        labRequests: { include: { results: true } },
      },
    },
  } as const;

  private async buildNurseAccess(
    hospitalization: NurseAccessHospitalization,
    userId?: string | null,
    actorClinicId?: string,
  ) {
    if (!userId) {
      return { mode: 'READ_ONLY', canWrite: false, reason: 'Utilisateur non identifie' };
    }

    const clinicId = actorClinicId ?? (await this.clinicContext.requireActorClinic({ userId }));
    if (!hospitalization.patient?.clinicId || hospitalization.patient.clinicId !== clinicId) {
      return { mode: 'READ_ONLY', canWrite: false, reason: 'Hospitalisation hors établissement' };
    }

    const assignments = hospitalization.nurseAssignments || [];
    const assignedToCoverage = assignments.some((assignment) => assignment.nurseId === userId && !assignment.releasedAt);
    const [assignedShift, currentShift] = await Promise.all([
      this.nurseScheduling.activeShiftForUser(hospitalization.nurseInChargeId, hospitalization.serviceUnitId),
      this.nurseScheduling.activeShiftForUser(userId, hospitalization.serviceUnitId),
    ]);

    if (hospitalization.nurseInChargeId === userId || assignedToCoverage) {
      if (!currentShift) {
        return { mode: 'READ_ONLY', canWrite: false, reason: 'Votre shift actif n est pas ouvert' };
      }
      return { mode: 'WRITE', canWrite: true, reason: 'Infirmier responsable en shift actif' };
    }

    const hospitalizationClinicId = hospitalization.patient?.clinicId;
    const relayEnabled = hospitalizationClinicId
      ? await this.prisma.clinic.findFirst({
          where: { id: hospitalizationClinicId, autoNurseRelayEnabled: true },
          select: { id: true },
        })
      : null;

    if (!assignedShift && assignments.length === 0 && currentShift && relayEnabled) {
      return {
        mode: 'WRITE',
        canWrite: true,
        automaticRelay: true,
        reason: 'Relai automatique autorisé par la politique de l’établissement.',
      };
    }

    return {
      mode: 'READ_ONLY',
      canWrite: false,
      reason: !assignedShift && assignments.length === 0 && currentShift
        ? 'Relai automatique désactivé par la politique de l’établissement.'
        : 'Lecture clinique autorisee',
    };
  }

  /** A relay is never inferred silently: the first write performed under the
   * explicit clinic policy leaves a minimal, non-clinical audit trail. */
  private async auditAutomaticNurseRelay(
    hospitalization: { id: string; patientId: string; patient?: { clinicId?: string | null } },
    nurseId: string | undefined,
    access: { automaticRelay?: boolean },
    action: string,
  ) {
    if (!nurseId || !access.automaticRelay) return;
    await this.prisma.auditTrail.create({
      data: {
        actorId: nurseId,
        entity: 'HOSPITALIZATION',
        entityId: hospitalization.id,
        action: 'ACCESS',
        after: {
          event: 'NURSE_RELAY_ASSUMED',
          hospitalizationId: hospitalization.id,
          patientId: hospitalization.patientId,
          clinicId: hospitalization.patient?.clinicId ?? null,
          writeAction: action,
        },
      },
    });
  }

  /** Nurses actually on duty now, with their live active workload.
   * The roster is based on registered Employee/Shift records; it never infers availability from a name alone.
   */
  async getAvailableNurses(serviceUnitId?: string, currentUser?: AuthenticatedActor) {
    const scope = await this.clinicScope(currentUser);
    const clinicId = scope.patient.clinicId;
    const nurses = await this.prisma.user.findMany({
      where: {
        status: 'ACTIVE',
        primaryRole: 'NURSE',
        clinicId,
        Employee: { some: { status: 'ACTIVE', clinicId, ...(serviceUnitId ? { OR: [{ serviceUnitId }, { serviceUnitId: null }] } : {}) } },
      },
      select: { id: true, displayName: true, firstName: true, lastName: true, specialty: true },
      orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
    });

    const capacity = await this.nurseScheduling.nurseCapacity(clinicId, serviceUnitId);
    const workloadRows = nurses.length
      ? await this.prisma.hospitalizationNurseAssignment.groupBy({
          by: ['nurseId'],
          where: {
            nurseId: { in: nurses.map((nurse) => nurse.id) },
            releasedAt: null,
            hospitalization: { patient: { clinicId }, status: { in: ['ADMITTED', 'TRANSFERRED'] } },
          },
          _count: { _all: true },
        })
      : [];
    const workloads = new Map(workloadRows.map((row) => [row.nurseId, row._count._all]));
    const coverageByNurse = await this.nurseScheduling.scheduledShiftsForCoverage(
      nurses.map((nurse) => nurse.id),
      clinicId,
      serviceUnitId,
    );
    const available = nurses.flatMap((nurse) => (['DAY', 'NIGHT'] as const).map((coverage) => {
      const shift = coverageByNurse.get(nurse.id)?.[coverage];
      if (!shift) return null;
      const activePatients = workloads.get(nurse.id) ?? 0;
      return {
        ...nurse,
        coverage,
        shiftStartAt: shift.startAt,
        shiftEndAt: shift.endAt,
        activePatients,
        capacity,
        remainingCapacity: Math.max(0, capacity - activePatients),
        available: activePatients < capacity,
      };
    }));

    return available.filter(Boolean);
  }

  async create(createHospitalizationDto: CreateHospitalizationDto, actorId?: string) {
    if (!actorId) throw new ForbiddenException('Médecin authentifié requis.');
    const actor = await this.prisma.user.findUnique({ where: { id: actorId }, select: { primaryRole: true, clinicId: true } });
    if (actor?.primaryRole !== 'PHYSICIAN') throw new ForbiddenException('Seul le médecin responsable peut hospitaliser.');
    if (!actor.clinicId) throw new ForbiddenException('Le médecin doit être rattaché à un établissement.');
    const sourceConsultation = await this.prisma.consultation.findFirst({ where: { id: createHospitalizationDto.consultationId, clinicId: actor.clinicId, deletedAt: null } });
    if (!sourceConsultation || sourceConsultation.patientId !== createHospitalizationDto.patientId || sourceConsultation.providerId !== actorId) {
      throw new BadRequestException('La consultation source doit appartenir au patient et au médecin connecté.');
    }
    const patient = await this.prisma.patient.findFirst({ where: { id: createHospitalizationDto.patientId, clinicId: actor.clinicId, deletedAt: null }, select: { id: true } });
    if (!patient) throw new ForbiddenException('Patient hors établissement ou introuvable.');
    if (!createHospitalizationDto.bedId) {
      throw new BadRequestException('Un lit réel doit être sélectionné pour hospitaliser le patient.');
    }
    if (createHospitalizationDto.serviceUnitId) {
      const unit = await this.prisma.serviceUnit.findFirst({
        where: { id: createHospitalizationDto.serviceUnitId, clinicId: actor.clinicId, active: true, deletedAt: null },
        select: { id: true },
      });
      if (!unit) throw new BadRequestException('L’unité de service est inactive, introuvable ou hors établissement.');
    }
    const created = await this.prisma.$transaction(async (tx) => {
      const bedId = createHospitalizationDto.bedId;
      const assignedBed = await this.bedAssignments.assertAvailable(tx, bedId, actor.clinicId);

      const { bedId: _bedId, consultationId: _consultationId, physicianId: _physicianId, dayNurseId, nightNurseId, ...hospitalizationData } = createHospitalizationDto;
      const requestedAssignments = [
        dayNurseId ? { nurseId: dayNurseId, coverage: 'DAY' as const } : null,
        nightNurseId ? { nurseId: nightNurseId, coverage: 'NIGHT' as const } : null,
      ].filter(Boolean) as Array<{ nurseId: string; coverage: 'DAY' | 'NIGHT' }>;
      if (hospitalizationData.nurseInChargeId) {
        const nurseInCharge = await tx.user.findFirst({
          where: {
            id: hospitalizationData.nurseInChargeId,
            status: 'ACTIVE',
            deletedAt: null,
            primaryRole: 'NURSE',
            clinicId: actor.clinicId,
            Employee: {
              some: {
                status: 'ACTIVE',
                clinicId: actor.clinicId,
                ...(hospitalizationData.serviceUnitId
                  ? { OR: [{ serviceUnitId: hospitalizationData.serviceUnitId }, { serviceUnitId: null }] }
                  : {}),
              },
            },
          },
          select: { id: true },
        });
        if (!nurseInCharge) {
          throw new BadRequestException('Infirmier responsable indisponible dans cet établissement.');
        }
      }
      if (dayNurseId && dayNurseId === nightNurseId) {
        throw new BadRequestException('Les couvertures de jour et de nuit doivent être attribuées à deux infirmiers distincts.');
      }
      const capacity = await this.nurseScheduling.nurseCapacity(actor.clinicId, hospitalizationData.serviceUnitId);
      for (const assignment of requestedAssignments) {
        // Capacity is shared by every active assignment of this nurse in the
        // clinic.  Serialize the count/create pair on that stable resource;
        // otherwise two concurrent admissions can both observe the same last
        // available slot.
        await tx.$executeRaw(
          Prisma.sql`
            SELECT pg_advisory_xact_lock(
              hashtext(${`nurse-capacity:${actor.clinicId}:${assignment.nurseId}`})
            )
          `,
        );
        const nurse = await tx.user.findFirst({
          where: {
            id: assignment.nurseId,
            status: 'ACTIVE',
            primaryRole: 'NURSE',
            clinicId: actor.clinicId,
            Employee: { some: { status: 'ACTIVE', clinicId: actor.clinicId, ...(hospitalizationData.serviceUnitId ? { OR: [{ serviceUnitId: hospitalizationData.serviceUnitId }, { serviceUnitId: null }] } : {}) } },
          },
        });
        if (!nurse) throw new BadRequestException(`Infirmier ${assignment.coverage === 'DAY' ? 'de jour' : 'de nuit'} indisponible.`);
        const scheduledShift = await this.nurseScheduling.scheduledShiftForCoverage(assignment.nurseId, assignment.coverage, hospitalizationData.serviceUnitId);
        if (!scheduledShift) throw new BadRequestException(`Cet infirmier n'est pas planifié pour la couverture ${assignment.coverage === 'DAY' ? 'de jour' : 'de nuit'} aujourd'hui.`);
        const activeLoad = await tx.hospitalizationNurseAssignment.count({ where: { nurseId: assignment.nurseId, releasedAt: null, hospitalization: { patient: { clinicId: actor.clinicId }, status: { in: ['ADMITTED', 'TRANSFERRED'] } } } });
        if (activeLoad >= capacity) throw new BadRequestException(`Cet infirmier a déjà atteint la limite configurée de ${capacity} patients hospitalisés.`);
      }
      // Build the persistence payload explicitly. Client input never controls
      // the responsible physician, status or any relation outside this flow.
      const hospitalization = await tx.hospitalization.create({
        data: {
          patientId: hospitalizationData.patientId,
          clinicId: actor.clinicId,
          serviceUnitId: hospitalizationData.serviceUnitId || null,
          admittedAt: hospitalizationData.admittedAt ? new Date(hospitalizationData.admittedAt) : undefined,
          admissionReason: hospitalizationData.admissionReason,
          dischargeReason: hospitalizationData.dischargeReason || null,
          bedNumber: assignedBed.code,
          nurseInChargeId: hospitalizationData.nurseInChargeId || null,
          physicianId: actorId,
        },
      });
      // A hospitalization may refer to a signed encounter without rewriting it.
      // Only an open encounter receives the reverse link, under a status predicate.
      await tx.consultation.updateMany({ where: { id: createHospitalizationDto.consultationId, status: { in: ['DRAFT', 'IN_PROGRESS'] }, deletedAt: null }, data: { hospitalizationId: hospitalization.id, version: { increment: 1 } } });
      if (requestedAssignments.length) {
        await tx.hospitalizationNurseAssignment.createMany({ data: requestedAssignments.map((assignment) => ({ ...assignment, hospitalizationId: hospitalization.id, assignedById: actorId })) });
      }

      await this.bedAssignments.claim(tx, bedId, hospitalization.id);

      await this.patientWorkflow.requireTransition(
        tx,
        createHospitalizationDto.patientId,
        PatientWorkflowStatus.HOSPITALISE,
        actor.clinicId,
      );
      await tx.medicalHistory.create({
        data: {
          patientId: createHospitalizationDto.patientId,
          kind: 'HOSPITALIZATION_DECLARED',
          details: JSON.stringify({
            hospitalizationId: hospitalization.id,
            admissionReason: createHospitalizationDto.admissionReason,
            bedNumber: assignedBed.code,
            serviceUnitId: createHospitalizationDto.serviceUnitId || null,
            consultationId: createHospitalizationDto.consultationId,
            physicianId: actorId,
            nurseInChargeId: createHospitalizationDto.nurseInChargeId || null,
          }),
          createdById: actorId,
        },
      });
      return hospitalization;
    });
    // Notification failure must not roll back the already committed hospitalization.
    await this.notifyStay(created.id, 'Nouvelle hospitalisation', `Patient hospitalisé : ${created.admissionReason}`, 'MEDIUM', [created.nurseInChargeId]);
    return created;
  }

  private async clinicScope(currentUser?: AuthenticatedActor) {
    const clinicId = await this.clinicContext.requireActorClinic(currentUser);
    return { patient: { clinicId } };
  }

  async findAll(currentUser?: any, requestedLimit = 100) {
    const take = Math.min(Math.max(requestedLimit, 1), 250);
    const scope = await this.clinicScope(currentUser);
    return this.prisma.hospitalization.findMany({
      where: scope,
      include: this.hospitalizationInclude,
      orderBy: { admittedAt: 'desc' },
      take,
    });
  }

  async getNurseHospitalizations(currentUser?: any) {
    const userId = currentUser?.userId || currentUser?.id;
    const scope = await this.clinicScope(currentUser);
    const clinicId = scope.patient.clinicId;
    const hospitalizations = await this.prisma.hospitalization.findMany({
      where: { ...scope, status: { in: ['ADMITTED', 'TRANSFERRED'] } },
      include: {
        ...this.hospitalizationInclude,
        patient: {
          include: {
            vitalSigns: { orderBy: { recordedAt: 'desc' }, take: 20, include: { recordedBy: { select: PUBLIC_USER_SELECT } } },
            medicalHistories: { orderBy: { eventDate: 'desc' }, take: 50, include: { createdBy: { select: PUBLIC_USER_SELECT } } },
          },
        },
      },
      orderBy: { admittedAt: 'desc' },
    });

    const hospitalizationsWithAccess = await Promise.all(
      hospitalizations.map(async (hospitalization) => ({
        hospitalization,
        access: await this.buildNurseAccess(hospitalization, userId, clinicId),
      })),
    );

    return hospitalizationsWithAccess
      .filter(({ hospitalization, access }) => access.canWrite || hospitalization.nurseInChargeId === userId)
      .map(({ hospitalization, access }) => ({
        ...hospitalization,
        access,
      }));
  }

  async getNurseRounds(currentUser?: any) {
    const userId = currentUser?.userId || currentUser?.id;
    if (!userId) throw new ForbiddenException('Utilisateur authentifié requis.');
    const hospitalizations = await this.getNurseHospitalizations(currentUser);
    const now = new Date();
    const byId = new Map(hospitalizations.map((item: any) => [item.id, item]));
    if (!byId.size) return [];
    const recurring = await this.careRounds?.roundsForStays(hospitalizations.map((item) => ({
      id: item.id, room: item.bed?.room?.number || item.bedNumber || 'Non assignée', bed: item.bed?.code || item.bedNumber || null,
      service: item.ServiceUnit?.name || null, canWrite: Boolean(item.access?.canWrite), reason: item.access?.reason || '',
    }))) ?? [];
    const tasks = await this.prisma.nursingCareTask.findMany({
      where: {
        hospitalizationId: { in: [...byId.keys()] },
        status: { not: 'CANCELLED' },
      },
      orderBy: { dueAt: 'asc' },
      take: 250,
    });

    return tasks.map((task) => {
      const hospitalization: any = byId.get(task.hospitalizationId);
      const overdue = task.status === 'PENDING' && task.dueAt.getTime() < now.getTime();
      return {
        id: task.id,
        hospitalizationId: task.hospitalizationId,
        patientId: hospitalization.patientId,
        scheduledAt: task.dueAt,
        patient: [hospitalization.patient?.firstName, hospitalization.patient?.middleName, hospitalization.patient?.lastName].filter(Boolean).join(' ') || 'Patient non identifié',
        room: hospitalization.bed?.room?.number || hospitalization.bedNumber || 'Non assignée',
        bed: hospitalization.bed?.code || hospitalization.bedNumber || null,
        title: task.title,
        instructions: task.instructions,
        priority: task.status === 'ESCALATED' || /urgence|critique|critical/i.test(task.title + ' ' + (task.instructions || '')) ? 'HIGH' : 'NORMAL',
        status: overdue ? 'OVERDUE' : task.status,
        completedAt: task.completedAt,
        escalationReason: task.escalationReason,
        updatedAt: task.updatedAt,
        service: hospitalization.ServiceUnit?.name || null,
        access: hospitalization.access,
      };
    }).concat(recurring as never[]);
  }

  async updateNurseCareTask(taskId: string, dto: UpdateNursingCareTaskDto, userId?: string, offlineReplay = false) {
    if (!userId) throw new ForbiddenException('Utilisateur authentifié requis.');
    const task = await this.prisma.nursingCareTask.findUnique({
      where: { id: taskId },
      include: { hospitalization: { include: this.hospitalizationInclude } },
    });
    if (!task || ['CANCELLED', 'COMPLETED'].includes(task.status)) {
      throw new BadRequestException('Tâche introuvable ou déjà clôturée.');
    }
    const access = await this.buildNurseAccess(task.hospitalization, userId);
    const isAssigned = task.assignedNurseId === userId;
    if (!access.canWrite || (!isAssigned && task.assignedNurseId !== null)) {
      throw new ForbiddenException('Cette tâche n’est pas attribuée à l’infirmier connecté ou son shift est inactif.');
    }
    await this.auditAutomaticNurseRelay(task.hospitalization, userId, access, 'NURSING_CARE_TASK_UPDATED');
    const observation = dto.observation?.trim();
    const escalationReason = dto.escalationReason?.trim();
    if (dto.status === 'COMPLETED' && !observation) {
      throw new BadRequestException('Une observation est obligatoire pour attester l’exécution du soin.');
    }
    if (dto.status === 'ESCALATED' && !(escalationReason || observation)) {
      throw new BadRequestException('Le motif de l’escalade est obligatoire.');
    }
    // Server time online; an offline replay keeps the time it was really done, flagged.
    const recorded = resolveRecordedTime(dto.performedAt, 'du soin', offlineReplay);
    const now = recorded.performedAt;
    const updated = await this.prisma.$transaction(async (tx) => {
      const careTask = await tx.nursingCareTask.update({
        where: { id: taskId },
        data: {
          status: dto.status,
          completedAt: dto.status === 'COMPLETED' ? now : null,
          completedById: dto.status === 'COMPLETED' ? userId : null,
          completionReceivedAt: dto.status === 'COMPLETED' ? recorded.receivedAt : null,
          completionRecordedOffline: dto.status === 'COMPLETED' && recorded.recordedOffline,
          escalationReason: dto.status === 'ESCALATED' ? escalationReason || observation || null : null,
        },
      });
      await tx.medicalHistory.create({
        data: {
          patientId: task.hospitalization.patientId,
          kind: 'NURSING_CARE_TASK',
          details: JSON.stringify({
            taskId,
            hospitalizationId: task.hospitalizationId,
            status: dto.status,
            observation: observation || null,
            escalationReason: escalationReason || null,
            performedAt: now.toISOString(),
            receivedAt: recorded.receivedAt.toISOString(),
            recordedOffline: recorded.recordedOffline,
          }),
          createdById: userId,
        },
      });
      return careTask;
    });
    if (dto.status === 'ESCALATED' && task.hospitalization.physicianId) {
      try {
        await this.notifications.createAndEmit({
          recipientId: task.hospitalization.physicianId,
          patientId: task.hospitalization.patientId,
          relatedEntity: 'nursing-care-task',
          relatedId: taskId,
          title: 'Escalade de soin infirmier',
          message: String(escalationReason || observation || task.title).slice(0, 1000),
          type: 'ALERT',
          priority: 'HIGH',
        });
      } catch {
        // The escalated task is committed; delivery is best-effort and must not turn the save into an error.
      }
    }
    return updated;
  }

  async recordNurseRound(id: string, userId: string | undefined, body: any, offlineReplay = false) {
    const hospitalization = await this.findOneForActor(id, { userId });
    const access = await this.buildNurseAccess(hospitalization, userId);
    if (!access.canWrite) {
      throw new ForbiddenException('Ecriture non autorisee pour cette hospitalisation');
    }
    await this.auditAutomaticNurseRelay(hospitalization, userId, access, 'NURSE_ROUND_RECORDED');

    const action = body?.action || 'observation';
    const recorded = resolveRecordedTime(body?.performedAt, 'de l’observation', offlineReplay);
    const performedAt = recorded.performedAt;
    const kind =
      action === 'done'
        ? 'NURSE_ROUND_DONE'
        : action === 'problem'
          ? 'NURSE_PROBLEM'
          : 'NURSE_OBSERVATION';

    const history = await this.prisma.medicalHistory.create({
      data: {
        patientId: hospitalization.patientId,
        kind,
        details: JSON.stringify({
          hospitalizationId: id,
          observation: body?.observation || body?.notes || null,
          problem: body?.problem || null,
          escalated: Boolean(body?.escalated),
          accessReason: access.reason,
          performedAt: performedAt.toISOString(),
          receivedAt: recorded.receivedAt.toISOString(),
          recordedOffline: recorded.recordedOffline,
        }),
        createdById: userId || null,
      },
      include: { createdBy: { select: PUBLIC_USER_SELECT } },
    });

    if (kind === 'NURSE_PROBLEM') {
      // The nursing event remains persisted even if a secondary notification fails.
      await this.notifyStay(id, 'Problème infirmier signalé', String(body?.problem || body?.observation || 'Problème signalé pendant la tournée').slice(0, 1000), body?.escalated ? 'HIGH' : 'MEDIUM', [hospitalization.physicianId]);
    }

    return history;
  }

  async createCareTask(id: string, dto: CreateNursingCareTaskDto, actorId?: string) {
    const hospitalization = await this.findOneForActor(id, { userId: actorId });
    if (!actorId || hospitalization.physicianId !== actorId) {
      throw new ForbiddenException('Seul le médecin responsable peut planifier un soin.');
    }
    const dueAt = new Date(dto.dueAt);
    if (Number.isNaN(dueAt.getTime()) || dueAt <= new Date()) throw new BadRequestException('L’échéance du soin doit être future.');
    if (dto.assignedNurseId) {
      const assignment = hospitalization.nurseAssignments?.find((item: any) => item.nurseId === dto.assignedNurseId && !item.releasedAt);
      if (!assignment) throw new BadRequestException('L’infirmier choisi n’est pas affecté à cette hospitalisation.');
    }
    if (dto.prescriptionLineId) {
      const line = await this.prisma.prescriptionLine.findFirst({ where: { id: dto.prescriptionLineId, prescription: { patientId: hospitalization.patientId, clinicId: hospitalization.clinicId, status: { in: ['PRESCRIBED', 'PARTIALLY_DISPENSED', 'DISPENSED'] }, deletedAt: null } } });
      if (!line) throw new BadRequestException('La ligne de prescription ne correspond pas au patient hospitalisé.');
    }
    return this.prisma.nursingCareTask.create({
      data: { hospitalizationId: id, assignedNurseId: dto.assignedNurseId || null, prescriptionLineId: dto.prescriptionLineId || null, title: dto.title.trim(), instructions: dto.instructions || null, dueAt },
    });
  }

  async recordMedicationAdministration(id: string, dto: RecordMedicationAdministrationDto, userId?: string, offlineReplay = false) {
    const hospitalization = await this.findOneForActor(id, { userId });
    const access = await this.buildNurseAccess(hospitalization, userId);
    if (!access.canWrite || !userId) throw new ForbiddenException('Administration non autorisée pour cette hospitalisation.');
    await this.auditAutomaticNurseRelay(hospitalization, userId, access, 'MEDICATION_ADMINISTRATION_RECORDED');
    const line = await this.prisma.prescriptionLine.findFirst({ where: { id: dto.prescriptionLineId, deletedAt: null, prescription: { patientId: hospitalization.patientId, clinicId: hospitalization.clinicId, status: { in: ['PRESCRIBED', 'PARTIALLY_DISPENSED', 'DISPENSED'] }, deletedAt: null } } });
    if (!line) throw new BadRequestException('Prescription active introuvable pour ce patient.');
    if (dto.status !== 'ADMINISTERED' && !dto.reason?.trim()) throw new BadRequestException('Un motif est obligatoire pour une dose refusée, suspendue ou manquée.');
    const recorded = resolveRecordedTime(dto.administeredAt, 'd’administration', offlineReplay);
    const now = recorded.performedAt;
    return this.prisma.$transaction(async (tx) => {
      const administration = await tx.medicationAdministration.create({
        data: { hospitalizationId: id, prescriptionLineId: line.id, administeredById: userId, scheduledAt: now, administeredAt: dto.status === 'ADMINISTERED' ? now : null, status: dto.status, doseGiven: dto.doseGiven || null, reason: dto.reason || null, observation: dto.observation || null, recordedOffline: recorded.recordedOffline, receivedAt: recorded.receivedAt },
      });
      await tx.medicalHistory.create({
        data: { patientId: hospitalization.patientId, kind: 'MEDICATION_ADMINISTRATION', details: JSON.stringify({ administrationId: administration.id, hospitalizationId: id, prescriptionLineId: line.id, status: dto.status, reason: dto.reason || null, receivedAt: recorded.receivedAt.toISOString(), recordedOffline: recorded.recordedOffline }), createdById: userId },
      });
      return administration;
    });
  }

  async search(query: string, currentUser?: any) {
    const normalized = query?.trim();
    if (!normalized) {
      throw new BadRequestException('Un critère de recherche est obligatoire.');
    }
    const scope = await this.clinicScope(currentUser);

    return this.prisma.hospitalization.findMany({
      where: {
        ...scope,
        OR: [
          { patient: { firstName: { contains: normalized, mode: 'insensitive' } } },
          { patient: { lastName: { contains: normalized, mode: 'insensitive' } } },
          { patient: { externalId: { contains: normalized, mode: 'insensitive' } } },
          { ServiceUnit: { name: { contains: normalized, mode: 'insensitive' } } },
          { bed: { room: { number: { contains: normalized, mode: 'insensitive' } } } },
          { admissionReason: { contains: normalized, mode: 'insensitive' } },
        ],
      },
      include: this.hospitalizationInclude,
    });
  }

  async getStats(currentUser?: any) {
    const scope = await this.clinicScope(currentUser);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today);
    tomorrow.setDate(today.getDate() + 1);

    const [hospitalized, availableRooms, totalBeds, occupiedBeds, admissionsToday, emergencyAdmissions] = await Promise.all([
      this.prisma.hospitalization.count({ where: { ...scope, status: { in: ['ADMITTED', 'TRANSFERRED'] } } }),
      this.prisma.room.count({ where: { serviceUnit: { clinicId: scope.patient.clinicId }, status: 'AVAILABLE' } }),
      this.prisma.bed.count({ where: { room: { serviceUnit: { clinicId: scope.patient.clinicId } } } }),
      this.prisma.bed.count({ where: { room: { serviceUnit: { clinicId: scope.patient.clinicId } }, status: 'OCCUPIED' } }),
      this.prisma.hospitalization.count({ where: { ...scope, admittedAt: { gte: today, lt: tomorrow } } }),
      this.prisma.hospitalization.count({
        where: {
          ...scope,
          OR: [
            { admissionReason: { contains: 'urgence', mode: 'insensitive' } },
            { ServiceUnit: { name: { contains: 'urgence', mode: 'insensitive' } } },
          ],
        },
      }),
    ]);

    return {
      hospitalized,
      availableRooms,
      capacityRate: totalBeds > 0 ? Math.round((occupiedBeds / totalBeds) * 100) : 0,
      admissionsToday,
      emergencyAdmissions,
      totalBeds,
      occupiedBeds,
    };
  }

  async getRoomInventory(currentUser?: any) {
    const scope = await this.clinicScope(currentUser);
    const rooms = await this.prisma.room.findMany({
      where: {
        serviceUnit: {
          clinicId: scope.patient.clinicId,
          category: 'OTHER_CLINICAL',
          active: true,
          deletedAt: null,
        },
      },
      include: {
        serviceUnit: true,
        beds: {
          select: {
            id: true,
            code: true,
            status: true,
          },
        },
      },
    });
    return rooms.map((room) => {
      const totalBeds = room.beds.length;
      const occupiedBeds = room.beds.filter((bed) => bed.status === 'OCCUPIED').length;
      return {
        id: room.id,
        number: room.number,
        service: room.serviceUnit.name,
        totalBeds,
        occupiedBeds,
        availableBeds: totalBeds - occupiedBeds,
        status: room.status,
        beds: room.beds,
      };
    });
  }

  async findOne(id: string) {
    const hospitalization = await this.prisma.hospitalization.findUnique({ where: { id }, include: this.hospitalizationInclude });
    if (!hospitalization) {
      throw new NotFoundException('Hospitalisation introuvable');
    }
    return hospitalization;
  }

  async findOneForActor(id: string, currentUser?: AuthenticatedActor) {
    const scope = await this.clinicScope(currentUser);
    const hospitalization = await this.prisma.hospitalization.findFirst({
      where: { id, ...scope },
      include: this.hospitalizationInclude,
    });
    if (!hospitalization) throw new NotFoundException('Hospitalisation introuvable.');
    return hospitalization;
  }

  async getTimeline(id: string, currentUser?: AuthenticatedActor) {
    await this.findOneForActor(id, currentUser);
    const events = await this.prisma.notification.findMany({
      where: { relatedEntity: 'hospitalization', relatedId: id },
      orderBy: { sendAt: 'desc' },
    });
    return events.map((event) => ({
      id: event.id,
      date: event.sendAt?.toISOString() ?? event.createdAt.toISOString(),
      event: `${event.title} - ${event.message}`,
      type: event.priority,
    }));
  }

  async update(id: string, updateHospitalizationDto: UpdateHospitalizationDto, actorId?: string) {
    if (!actorId) {
      throw new ForbiddenException('Médecin authentifié requis.');
    }

    const actor = await this.clinicContext.requireOperationalActor({
      userId: actorId,
    });
    if (actor.primaryRole !== RoleSlug.PHYSICIAN) {
      throw new ForbiddenException('Seul un médecin peut modifier une hospitalisation.');
    }

    const current = await this.findOneForActor(id, { userId: actor.id });
    if (current.physicianId !== actor.id) {
      throw new ForbiddenException('Seul le médecin responsable peut modifier cette hospitalisation.');
    }
    if (
      current.status === HospitalizationStatus.DISCHARGED ||
      current.status === HospitalizationStatus.CANCELLATION_REQUESTED
    ) {
      throw new BadRequestException('Cette hospitalisation est clôturée et ne peut plus être modifiée.');
    }

    const requestedStatus = updateHospitalizationDto.status;
    if (
      requestedStatus !== undefined &&
      requestedStatus !== HospitalizationStatus.DISCHARGED &&
      requestedStatus !== current.status
    ) {
      throw new BadRequestException('Seule la sortie du patient est autorisée par cette procédure.');
    }
    if (
      requestedStatus === HospitalizationStatus.DISCHARGED &&
      !updateHospitalizationDto.dischargeReason?.trim()
    ) {
      throw new BadRequestException('Le motif de sortie est obligatoire pour clôturer une hospitalisation.');
    }

    const data: Prisma.HospitalizationUpdateInput = {
      version: { increment: 1 },
    };

    if (updateHospitalizationDto.serviceUnitId !== undefined) {
      const serviceUnit = updateHospitalizationDto.serviceUnitId
        ? await this.prisma.serviceUnit.findFirst({
            where: {
              id: updateHospitalizationDto.serviceUnitId,
              clinicId: actor.clinicId,
              active: true,
              deletedAt: null,
            },
            select: { id: true },
          })
        : null;
      if (updateHospitalizationDto.serviceUnitId && !serviceUnit) {
        throw new NotFoundException('Unité de service introuvable dans cet établissement.');
      }
      data.ServiceUnit = serviceUnit
        ? { connect: { id: serviceUnit.id } }
        : { disconnect: true };
    }
    const effectiveServiceUnitId = updateHospitalizationDto.serviceUnitId !== undefined
      ? updateHospitalizationDto.serviceUnitId || null
      : current.serviceUnitId;
    if (updateHospitalizationDto.admittedAt !== undefined) {
      data.admittedAt = new Date(updateHospitalizationDto.admittedAt);
    }
    if (updateHospitalizationDto.admissionReason !== undefined) {
      data.admissionReason = updateHospitalizationDto.admissionReason.trim();
    }
    if (updateHospitalizationDto.dischargeReason !== undefined) {
      data.dischargeReason = updateHospitalizationDto.dischargeReason.trim() || null;
    }
    if (updateHospitalizationDto.nurseInChargeId !== undefined) {
      const nurse = updateHospitalizationDto.nurseInChargeId
        ? await this.prisma.user.findFirst({
            where: {
              id: updateHospitalizationDto.nurseInChargeId,
              clinicId: actor.clinicId,
              primaryRole: RoleSlug.NURSE,
              status: 'ACTIVE',
              deletedAt: null,
              Employee: {
                some: {
                  status: 'ACTIVE',
                  clinicId: actor.clinicId,
                  ...(effectiveServiceUnitId
                    ? { OR: [{ serviceUnitId: effectiveServiceUnitId }, { serviceUnitId: null }] }
                    : {}),
                },
              },
            },
            select: { id: true },
          })
        : null;
      if (updateHospitalizationDto.nurseInChargeId && !nurse) {
        throw new NotFoundException('Infirmier introuvable dans cet établissement.');
      }
      data.nurseInCharge = nurse
        ? { connect: { id: nurse.id } }
        : { disconnect: true };
    }

    if (requestedStatus === HospitalizationStatus.DISCHARGED) {
      data.status = HospitalizationStatus.DISCHARGED;
      data.dischargedAt = new Date();
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${`patient-workflow:${actor.clinicId}:${current.patientId}`}))`);
      if (requestedStatus === HospitalizationStatus.DISCHARGED) {
        // Re-read under the lock: a concurrent discharge or cancellation wins.
        const fresh = await tx.hospitalization.findFirst({ where: { id: current.id, clinicId: actor.clinicId }, select: { status: true } });
        if (!fresh || fresh.status === HospitalizationStatus.DISCHARGED || fresh.status === HospitalizationStatus.CANCELLATION_REQUESTED) {
          throw new BadRequestException('Cette hospitalisation est déjà clôturée.');
        }
        if (!this.inpatientCare) throw new BadRequestException('Contrôle des documents de sortie indisponible.');
        // Each discharge mode requires its signed documents; enforced here so no client can skip them.
        data.dischargeMode = await this.inpatientCare.assertDischargeAllowedInTx(tx, actor.clinicId, { id: current.id, patientId: current.patientId, admittedAt: current.admittedAt }, {
          mode: updateHospitalizationDto.dischargeMode,
          reason: updateHospitalizationDto.dischargeReason ?? '',
          noDischargeTreatment: updateHospitalizationDto.noDischargeTreatment === true,
        });
        data.dischargedById = actor.id;
      }
      const hospitalization = await tx.hospitalization.update({
        where: { id: current.id },
        data,
      });

      if (requestedStatus === HospitalizationStatus.DISCHARGED) {
        // The balance of the stay goes to the cashier, priced with the room before its bed is released.
        await this.stayBilling?.billInTx(tx, current.id, hospitalization.dischargedAt ?? new Date(), 'FINAL', actor.id);
        await tx.careSchedule.updateMany({ where: { hospitalizationId: current.id, stoppedAt: null }, data: { stoppedAt: new Date(), stoppedById: actor.id, stopReason: 'Sortie du patient' } });
        if (current.bed?.id) {
          await this.bedAssignments.release(tx, current.bed.id, current.id);
        }
        await tx.hospitalizationNurseAssignment.updateMany({
          where: { hospitalizationId: current.id, releasedAt: null },
          data: { releasedAt: new Date() },
        });
        const specialty = await tx.careEpisode.findFirst({ where: { patientId: current.patientId, clinicId: actor.clinicId }, select: { id: true } });
        if (!specialty) await this.patientWorkflow.requireTransition(tx, current.patientId, PatientWorkflowStatus.TERMINE, actor.clinicId);
        await tx.auditTrail.create({
          data: {
            actorId: actor.id,
            entity: 'HOSPITALIZATION',
            entityId: current.id,
            action: 'UPDATE',
            before: { status: current.status, bedId: current.bed?.id || null },
            after: {
              status: HospitalizationStatus.DISCHARGED,
              dischargeMode: data.dischargeMode ?? null,
              noDischargeTreatment: updateHospitalizationDto.noDischargeTreatment === true,
              bedReleased: Boolean(current.bed?.id),
              clinicId: actor.clinicId,
            },
          },
        });
      }

      return hospitalization;
    });
    await this.notifyStay(updated.id, requestedStatus === HospitalizationStatus.DISCHARGED ? 'Sortie du patient' : 'Hospitalisation mise à jour',
      requestedStatus === HospitalizationStatus.DISCHARGED ? `Sortie : ${updated.dischargeReason ?? ''}` : 'Détails du séjour modifiés par le médecin.', 'MEDIUM', [updated.nurseInChargeId]);
    return updated;
  }

  async remove(id: string, actorId?: string) {
    if (!actorId) throw new ForbiddenException('Administrateur authentifié requis.');
    const clinicId = await this.clinicContext.requireUserClinic(actorId);
    const hospitalization = await this.prisma.hospitalization.findFirst({
      where: { id, patient: { clinicId }, deletedAt: null },
      include: { bed: { select: { id: true } } },
    });
    if (!hospitalization) throw new NotFoundException('Hospitalisation introuvable dans cet établissement.');

    // A clinical admission is never physically deleted. Cancellation releases
    // operational resources while preserving the medico-legal record.
    await this.prisma.$transaction(async (tx) => {
      await tx.hospitalization.update({
        where: { id },
        data: { status: 'CANCELLATION_REQUESTED', dischargeReason: hospitalization.dischargeReason || 'Annulation administrative demandée' },
      });
      if (hospitalization.bed?.id) {
        await this.bedAssignments.release(tx, hospitalization.bed.id, id);
      }
      await tx.hospitalizationNurseAssignment.updateMany({
        where: { hospitalizationId: id, releasedAt: null },
        data: { releasedAt: new Date() },
      });
      await tx.auditTrail.create({
        data: {
          actorId,
          entity: 'HOSPITALIZATION',
          entityId: id,
          action: 'UPDATE',
          before: { status: hospitalization.status, bedId: hospitalization.bed?.id || null },
          after: { status: 'CANCELLATION_REQUESTED', resourcesReleased: true, clinicId },
        },
      });
    });
    await this.notifyStay(id, 'Annulation d’hospitalisation demandée', 'Les ressources associées ont été libérées ; le dossier reste archivé.', 'MEDIUM', [hospitalization.physicianId, hospitalization.nurseInChargeId]);
    return { cancelled: true, archived: true };
  }
}
