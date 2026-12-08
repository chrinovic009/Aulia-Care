import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ImagingModality, ImagingRequestStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PUBLIC_USER_SELECT } from '../core/public-user-select';
import { CreateImagingCatalogueDto } from './dto/create-imaging-catalogue.dto';
import { ClinicContextService } from '../core/clinic-context.service';
import { SaveImagingReportDto } from './dto/save-imaging-report.dto';
import { ImagingPreviewService } from './imaging-preview.service';
import type { MediaUpload } from '../messages/message-media.service';

type DashboardPeriod = 'TODAY' | 'YESTERDAY' | 'WEEK' | 'MONTH';

type DashboardServiceFilter = 'ALL' | 'EMERGENCY' | 'HOSPITALIZATION' | 'AMBULATORY';

@Injectable()
export class ImagingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clinicContext: ClinicContextService,
    private readonly imagingPreviews: ImagingPreviewService,
  ) {}

  private requireClinic(actorId?: string) {
    return this.clinicContext.requireOperationalActor({ userId: actorId });
  }

  private async requireRadiologist(actorId?: string) {
    const actor = await this.requireClinic(actorId);
    if (actor.primaryRole !== 'RADIOLOGIST') {
      throw new ForbiddenException(
        'Seul le radiologue peut modifier le catalogue d’imagerie de son établissement.',
      );
    }
    return actor;
  }

  async findAll(actorId?: string) {
    const actor = await this.requireClinic(actorId);
    return this.prisma.imagingRequest.findMany({
      where: {
        clinicId: actor.clinicId,
        deletedAt: null,
        status: { not: ImagingRequestStatus.AWAITING_PAYMENT },
        patient: { clinicId: actor.clinicId, deletedAt: null },
      },
      include: { patient: true, requestedBy: { select: PUBLIC_USER_SELECT }, consultation: true, report: { include: { amendments: { include: { author: { select: PUBLIC_USER_SELECT } }, orderBy: { version: 'asc' } } } }, machine: true, imagingCatalogue: true },
      orderBy: [{ urgency: 'desc' }, { createdAt: 'asc' }],
    });
  }

  async findCatalogue(actorId?: string) {
    const actor = await this.requireClinic(actorId);
    return this.prisma.imagingCatalogue.findMany({
      where: { clinicId: actor.clinicId, active: true, deletedAt: null },
      orderBy: [{ category: 'asc' }, { name: 'asc' }],
    });
  }

  async createCatalogue(dto: CreateImagingCatalogueDto, actorId?: string) {
    const actor = await this.requireRadiologist(actorId);
    const code = dto.code.trim().toUpperCase();
    const name = dto.name.trim();
    if (!code || !name) throw new BadRequestException('Le code et le nom de l examen sont requis.');
    const data = {
        code,
        name,
        modality: dto.modality,
        category: dto.category?.trim() || null,
        description: dto.description?.trim() || null,
        preparationInstructions: dto.preparationInstructions?.trim() || null,
        availableIncidences: dto.availableIncidences?.map((value) => value.trim()).filter(Boolean) || [],
        supportsContrast: Boolean(dto.supportsContrast),
        price: dto.price,
        turnaroundTimeMinutes: dto.turnaroundTimeMinutes ?? null,
        active: dto.active !== false,
      };
    const existing = await this.prisma.imagingCatalogue.findFirst({
      where: { code, clinicId: actor.clinicId },
    });
    // An archived catalogue item is revived so administrators can recreate a
    // previously removed examination without violating its unique code.
    if (existing && (existing.deletedAt || !existing.active)) {
      return this.prisma.imagingCatalogue.update({ where: { id: existing.id }, data: { ...data, deletedAt: null } });
    }
    if (existing) throw new BadRequestException('Un examen d’imagerie actif utilise déjà ce code.');
    return this.prisma.imagingCatalogue.create({ data: { ...data, clinicId: actor.clinicId } });
  }

  async removeCatalogue(id: string, actorId?: string) {
    const actor = await this.requireRadiologist(actorId);
    const catalogue = await this.prisma.imagingCatalogue.findFirst({
      where: { id, clinicId: actor.clinicId },
      include: { _count: { select: { imagingRequests: true } } },
    });
    if (!catalogue) throw new NotFoundException('Examen d’imagerie introuvable.');
    if (catalogue._count.imagingRequests === 0) {
      await this.prisma.imagingCatalogue.delete({ where: { id } });
      return { success: true, id, deleted: true, archived: false };
    }
    await this.prisma.imagingCatalogue.update({ where: { id }, data: { active: false, deletedAt: new Date(), code: `${catalogue.code}__ARCHIVED__${id.slice(0, 8)}` } });
    return { success: true, id, deleted: false, archived: true };
  }

  async findMachines(actorId?: string) {
    const actor = await this.requireClinic(actorId);
    return this.prisma.imagingMachine.findMany({
      where: { clinicId: actor.clinicId, deletedAt: null },
      orderBy: [{ name: 'asc' }],
    });
  }

  async createMachine(
    dto: { name: string; roomNumber?: string; isOperational?: boolean },
    actorId?: string,
  ) {
    const actor = await this.requireClinic(actorId);
    const name = typeof dto.name === 'string' ? dto.name.trim() : '';
    if (!name) {
      throw new BadRequestException('Le nom de l équipement est requis.');
    }

    return this.prisma.imagingMachine.create({
      data: {
        clinicId: actor.clinicId,
        name,
        roomNumber: typeof dto.roomNumber === 'string' && dto.roomNumber.trim() ? dto.roomNumber.trim() : null,
        isOperational: dto.isOperational !== false,
      },
    });
  }

  async findOne(id: string, actorId?: string) {
    const actor = await this.requireClinic(actorId);
    const imagingRequest = await this.prisma.imagingRequest.findFirst({
      where: { id, deletedAt: null, patient: { clinicId: actor.clinicId, deletedAt: null } },
      include: { patient: true, requestedBy: { select: PUBLIC_USER_SELECT }, consultation: true, report: { include: { amendments: { include: { author: { select: PUBLIC_USER_SELECT } }, orderBy: { version: 'asc' } } } }, machine: true, imagingCatalogue: true },
    });
    if (!imagingRequest) {
      throw new NotFoundException("Demande d'imagerie introuvable");
    }
    return imagingRequest;
  }

  /** The radiologist in charge or a radiology technician: they carry out the exams. */
  private async requireImagingStaff(actorId?: string) {
    const actor = await this.requireClinic(actorId);
    if (actor.primaryRole !== 'RADIOLOGIST' && actor.primaryRole !== 'RADIOLOGY_TECHNICIAN') {
      throw new ForbiddenException('Réservé au radiologue et aux techniciens de radiologie.');
    }
    return actor;
  }

  async updateStatus(id: string, rawStatus: string, actorId?: string) {
    const actor = await this.requireClinic(actorId);
    const request = await this.findOne(id, actor.id);
    const status = String(rawStatus || '').toUpperCase() as ImagingRequestStatus;
    if (!Object.values(ImagingRequestStatus).includes(status)) throw new BadRequestException('Statut de radiologie invalide.');
    const technician = actor.primaryRole === 'RADIOLOGY_TECHNICIAN';
    if (technician && status === 'VERIFIED') throw new ForbiddenException('La validation d’un examen revient au radiologue responsable.');
    const allowedTransitions: Partial<Record<ImagingRequestStatus, ImagingRequestStatus[]>> = {
      REQUESTED: ['SCHEDULED', 'CANCELLED'],
      SCHEDULED: ['IN_PROGRESS', 'CANCELLED'],
      IN_PROGRESS: ['COMPLETED', 'CANCELLED'],
      COMPLETED: ['VERIFIED'],
    };
    if (request.status !== status && !allowedTransitions[request.status]?.includes(status)) {
      throw new BadRequestException(`Transition radiologique interdite : ${request.status} vers ${status}.`);
    }
    if (['SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'VERIFIED'].includes(status)) {
      await this.assertRequestPaid(id, actor.clinicId);
    }
    const mutation = await this.prisma.imagingRequest.updateMany({
      where: { id, deletedAt: null, patient: { clinicId: actor.clinicId, deletedAt: null } },
      data: { status, ...(status === 'COMPLETED' ? { completedAt: new Date() } : {}), ...(technician && ['IN_PROGRESS', 'COMPLETED'].includes(status) ? { technicianId: actor.id } : {}) },
    });
    if (mutation.count !== 1) throw new NotFoundException("Demande d'imagerie introuvable");
    return this.prisma.imagingRequest.findFirstOrThrow({
      where: { id, deletedAt: null, patient: { clinicId: actor.clinicId, deletedAt: null } },
      include: { patient: true, report: true },
    });
  }

  async getDashboardOverview(
    rawPeriod: string = 'TODAY',
    rawModality: string = 'ALL',
    rawService: string = 'ALL',
    actorId?: string,
  ) {
    const actor = await this.requireClinic(actorId);
    const period = (rawPeriod || 'TODAY').toUpperCase() as DashboardPeriod;
    const modality = (rawModality || 'ALL').toUpperCase();
    const service = (rawService || 'ALL').toUpperCase() as DashboardServiceFilter;

    const now = new Date();
    let startDate: Date;
    let endDate: Date = now;

    switch (period) {
      case 'YESTERDAY':
        startDate = new Date(now);
        startDate.setDate(now.getDate() - 1);
        startDate.setHours(0, 0, 0, 0);
        endDate = new Date(now);
        endDate.setDate(now.getDate() - 1);
        endDate.setHours(23, 59, 59, 999);
        break;
      case 'WEEK':
        startDate = new Date(now);
        startDate.setDate(now.getDate() - 7);
        startDate.setHours(0, 0, 0, 0);
        break;
      case 'MONTH':
        startDate = new Date(now.getFullYear(), now.getMonth(), 1);
        break;
      case 'TODAY':
      default:
        startDate = new Date(now);
        startDate.setHours(0, 0, 0, 0);
        break;
    }

    const where: Prisma.ImagingRequestWhereInput = {
      clinicId: actor.clinicId,
      deletedAt: null,
      status: { not: ImagingRequestStatus.AWAITING_PAYMENT },
      patient: { clinicId: actor.clinicId, deletedAt: null },
      createdAt: {
        gte: startDate,
        lte: endDate,
      },
    };

    if (modality !== 'ALL') {
      where.modality = modality as ImagingModality;
    }

    const requests = await this.prisma.imagingRequest.findMany({
      where,
      include: {
        patient: true,
        consultation: { include: { hospitalization: true, appointment: true } },
        report: true,
        machine: true,
      },
      orderBy: [{ createdAt: 'asc' }],
    });

    const filteredRequests = requests.filter((request: any) => {
      const normalizedService = this.getServiceBucket(request);
      if (service !== 'ALL' && normalizedService !== service) return false;
      return true;
    });

    const completedStatuses = ['COMPLETED', 'VERIFIED'];
    const activeStatuses = ['REQUESTED', 'SCHEDULED', 'IN_PROGRESS'];
    const realized = filteredRequests.filter((request: any) => completedStatuses.includes(request.status)).length;
    const pending = filteredRequests.filter((request: any) => activeStatuses.includes(request.status)).length;

    const waitDurations = filteredRequests
      .map((request: any) => {
        const startTime = request.scheduledAt || request.completedAt || request.createdAt;
        if (!startTime) return 0;
        return Math.max(0, Math.round((new Date(startTime).getTime() - new Date(request.createdAt).getTime()) / 60000));
      })
      .filter((value: number) => value > 0);

    const durationDurations = filteredRequests
      .map((request: any) => {
        if (!request.scheduledAt || !request.completedAt) return 0;
        return Math.max(0, Math.round((new Date(request.completedAt).getTime() - new Date(request.scheduledAt).getTime()) / 60000));
      })
      .filter((value: number) => value > 0);

    const averageWaitMinutes = waitDurations.length ? Math.round(waitDurations.reduce((sum: number, value: number) => sum + value, 0) / waitDurations.length) : 0;
    const averageDurationMinutes = durationDurations.length ? Math.round(durationDurations.reduce((sum: number, value: number) => sum + value, 0) / durationDurations.length) : 0;

    const machineCount = await this.prisma.imagingMachine.count({
      where: { clinicId: actor.clinicId, deletedAt: null, isOperational: true },
    });
    const machineWorkMinutes = durationDurations.reduce((sum: number, value: number) => sum + value, 0);
    const occupancyRate = machineCount > 0 ? Math.min(100, Math.round((machineWorkMinutes / 60) / (12 * machineCount) * 100)) : 0;

    const hourlyActivity = this.buildHourlyActivity(filteredRequests);
    const modalityBreakdown = this.buildModalityBreakdown(filteredRequests);
    const workflowAlerts = this.buildWorkflowAlerts(filteredRequests);
    const activeQueue = this.buildActiveQueue(filteredRequests);
    const equipmentStatus = await this.buildEquipmentStatus(actor.clinicId);

    return {
      period,
      filters: { modality, service },
      metrics: {
        totalScheduled: filteredRequests.length,
        realized,
        pending,
        averageWaitMinutes,
        averageDurationMinutes,
        occupancyRate,
      },
      hourlyActivity,
      modalityBreakdown,
      workflowAlerts,
      activeQueue,
      equipmentStatus,
    };
  }

  private getServiceBucket(request: any): DashboardServiceFilter {
    if (request.urgency && ['URGENT', 'EMERGENCY', 'HIGH'].includes(String(request.urgency).toUpperCase())) {
      return 'EMERGENCY';
    }
    if (request.consultation?.hospitalizationId) {
      return 'HOSPITALIZATION';
    }
    return 'AMBULATORY';
  }

  private buildHourlyActivity(requests: any[]) {
    const bucket = new Map<string, { hour: string; emergencies: number; hospitalized: number; ambulatory: number; total: number }>();
    requests.forEach((request: any) => {
      const createdAt = new Date(request.createdAt);
      const hour = `${createdAt.getHours().toString().padStart(2, '0')}:00`;
      const entry = bucket.get(hour) || { hour, emergencies: 0, hospitalized: 0, ambulatory: 0, total: 0 };
      const serviceBucket = this.getServiceBucket(request);
      if (serviceBucket === 'EMERGENCY') entry.emergencies += 1;
      if (serviceBucket === 'HOSPITALIZATION') entry.hospitalized += 1;
      if (serviceBucket === 'AMBULATORY') entry.ambulatory += 1;
      entry.total += 1;
      bucket.set(hour, entry);
    });

    return Array.from(bucket.values()).sort((a, b) => a.hour.localeCompare(b.hour));
  }

  private buildModalityBreakdown(requests: any[]) {
    const bucket = new Map<string, number>();
    requests.forEach((request: any) => {
      const modality = request.modality || 'UNKNOWN';
      bucket.set(modality, (bucket.get(modality) || 0) + 1);
    });
    const total = requests.length || 1;
    return Array.from(bucket.entries()).map(([modality, count]) => ({ modality, count, percentage: Math.round((count / total) * 100) }));
  }

  private buildWorkflowAlerts(requests: any[]) {
    const now = Date.now();
    return requests
      .filter((request: any) => request.status === 'COMPLETED' && !request.report && request.completedAt)
      .map((request: any) => ({
        id: request.id,
        patientName: [request.patient?.lastName, request.patient?.firstName].filter(Boolean).join(' '),
        modality: request.modality,
        severity: this.getServiceBucket(request) === 'EMERGENCY' ? 'CRITIQUE' : 'ATTENTION',
        waitingMinutes: Math.max(0, Math.round((now - new Date(request.completedAt).getTime()) / 60000)),
        status: request.status,
        createdAt: request.createdAt,
      }))
      .sort((a, b) => b.waitingMinutes - a.waitingMinutes)
      .slice(0, 8);
  }

  private buildActiveQueue(requests: any[]) {
    return requests
      .filter((request: any) => ['REQUESTED', 'SCHEDULED', 'IN_PROGRESS'].includes(request.status))
      .map((request: any) => ({
        id: request.id,
        patientName: [request.patient?.lastName, request.patient?.firstName].filter(Boolean).join(' '),
        modality: request.modality,
        status: request.status,
        room: request.machine?.roomNumber || 'Salle non assignée',
        updatedAt: request.updatedAt,
      }))
      .slice(0, 8);
  }

  private async buildEquipmentStatus(clinicId: string) {
    const machines = await this.prisma.imagingMachine.findMany({
      where: { clinicId, deletedAt: null },
      orderBy: [{ name: 'asc' }],
    });
    return machines.map((machine: any) => ({
      id: machine.id,
      name: machine.name,
      roomNumber: machine.roomNumber,
      isOperational: machine.isOperational,
      status: machine.isOperational ? 'En service' : 'En panne',
      alertCount: machine.isOperational ? 0 : 1,
      updatedAt: machine.updatedAt,
    }));
  }

  async addReportPreview(id: string, file: MediaUpload | undefined, actorId?: string) {
    const actor = await this.requireImagingStaff(actorId);
    await this.assertRequestPaid(id, actor.clinicId);
    const saved = await this.imagingPreviews.save(file);
    try {
      return await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw(Prisma.sql`SELECT id FROM "ImagingRequest" WHERE id = ${id} FOR UPDATE`);
        const request = await tx.imagingRequest.findFirst({
          where: { id, clinicId: actor.clinicId, deletedAt: null, patient: { clinicId: actor.clinicId, deletedAt: null } },
          select: { report: { select: { id: true, verified: true, imagePaths: true } } },
        });
        if (!request) throw new NotFoundException("Demande d'imagerie introuvable");
        if (!request.report) throw new BadRequestException('Enregistrez d’abord un brouillon du compte rendu avant d’ajouter un aperçu.');
        if (request.report.verified) throw new ConflictException('Ce compte rendu est vérifié. Les aperçus ne peuvent plus être modifiés.');
        if (request.report.imagePaths.length >= 12) throw new BadRequestException('Un compte rendu peut contenir au maximum 12 aperçus.');
        return tx.imagingReport.update({
          where: { id: request.report.id },
          data: { imagePaths: [...request.report.imagePaths, saved.storageKey], version: { increment: 1 } },
        });
      });
    } catch (error) {
      await this.imagingPreviews.discard(saved.storageKey);
      throw error;
    }
  }

  async getReportPreview(id: string, rawIndex: string, actorId?: string) {
    const actor = await this.requireClinic(actorId);
    const index = Number(rawIndex);
    if (!Number.isInteger(index) || index < 0) throw new BadRequestException('Numéro d’aperçu invalide.');
    const request = await this.prisma.imagingRequest.findFirst({
      where: { id, clinicId: actor.clinicId, deletedAt: null, patient: { clinicId: actor.clinicId, deletedAt: null } },
      select: { report: { select: { imagePaths: true } } },
    });
    const storageKey = request?.report?.imagePaths[index];
    if (!storageKey) throw new NotFoundException('Aperçu radiologique introuvable.');
    return this.imagingPreviews.open(storageKey);
  }

  async saveReport(id: string, body: SaveImagingReportDto, interpretedById?: string) {
    const actor = await this.requireRadiologist(interpretedById);
    await this.findOne(id, actor.id);
    await this.assertRequestPaid(id, actor.clinicId);
    if (!body.findings?.trim() || !body.impression?.trim()) throw new BadRequestException('Les constatations et la conclusion sont obligatoires.');
    return this.prisma.$transaction(async (tx) => {
      // Serialize report creation, draft edits and verification for this request.
      await tx.$queryRaw(Prisma.sql`SELECT id FROM "ImagingRequest" WHERE id = ${id} FOR UPDATE`);
      const existing = await tx.imagingReport.findUnique({ where: { imagingRequestId: id } });
      if (existing?.verified) {
        throw new ConflictException('Ce compte rendu est vérifié. Utilisez un avenant motivé.');
      }
      const data = {
        interpretedById: actor.id,
        findings: body.findings.trim(),
        impression: body.impression.trim(),
        recommendations: body.recommendations?.trim() || null,
        verified: Boolean(body.verified),
        verifiedAt: body.verified ? new Date() : null,
      };
      const report = existing
        ? await tx.imagingReport.update({ where: { id: existing.id }, data: { ...data, version: { increment: 1 } } })
        : await tx.imagingReport.create({ data: { imagingRequestId: id, ...data } });
      const mutation = await tx.imagingRequest.updateMany({
        where: { id, deletedAt: null, patient: { clinicId: actor.clinicId, deletedAt: null } },
        data: { status: body.verified ? 'VERIFIED' : 'COMPLETED', completedAt: new Date() },
      });
      if (mutation.count !== 1) throw new NotFoundException("Demande d'imagerie introuvable");
      if (body.verified && !existing?.verified) {
        // The prescriber can now come back to the consultation and validate it.
        const request = await tx.imagingRequest.findUnique({ where: { id }, select: { requestedById: true, consultationId: true, patientId: true, bodyPart: true } });
        if (request?.requestedById) {
          await tx.notification.create({ data: { recipientId: request.requestedById, patientId: request.patientId, title: 'Compte rendu d’imagerie disponible', message: `Le compte rendu (${request.bodyPart}) est validé : la consultation peut être reprise et validée.`, type: 'SYSTEM', relatedEntity: request.consultationId ? 'consultation' : 'imaging-request', relatedId: request.consultationId ?? id } });
        }
      }
      return report;
    });
  }

  async amendReport(id: string, body: { reason: string; findings: string; impression: string; recommendations?: string; expectedVersion: number }, authorId?: string) {
    const actor = await this.requireRadiologist(authorId);
    if (!body.reason?.trim() || !body.findings?.trim() || !body.impression?.trim()) {
      throw new BadRequestException('Motif, constatations et conclusion sont obligatoires.');
    }
    if (!Number.isSafeInteger(body.expectedVersion) || body.expectedVersion < 1) {
      throw new BadRequestException('Version attendue invalide.');
    }
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw(Prisma.sql`SELECT id FROM "ImagingRequest" WHERE id = ${id} FOR UPDATE`);
      const request = await tx.imagingRequest.findFirst({
        where: { id, clinicId: actor.clinicId, deletedAt: null, patient: { clinicId: actor.clinicId, deletedAt: null } },
        select: { report: { select: { id: true, version: true, verified: true } } },
      });
      if (!request) throw new NotFoundException("Demande d'imagerie introuvable dans cet établissement.");
      if (!request.report?.verified) throw new ConflictException('Seul un rapport vérifié peut recevoir un avenant.');
      if (request.report.version !== body.expectedVersion) throw new ConflictException('Le compte rendu a changé. Rechargez sa version avant de créer un avenant.');
      const version = request.report.version + 1;
      const mutation = await tx.imagingReport.updateMany({
        where: { id: request.report.id, version: body.expectedVersion, verified: true },
        data: { version },
      });
      if (mutation.count !== 1) throw new ConflictException('Modification concurrente du compte rendu.');
      return tx.imagingReportAmendment.create({
        data: {
          reportId: request.report.id,
          clinicId: actor.clinicId,
          authorId: actor.id,
          version,
          reason: body.reason.trim(),
          findings: body.findings.trim(),
          impression: body.impression.trim(),
          recommendations: body.recommendations?.trim() || null,
        },
        include: { author: { select: PUBLIC_USER_SELECT } },
      });
    });
  }

  private async assertRequestPaid(imagingRequestId: string, clinicId: string) {
    const invoice = await this.prisma.invoice.findFirst({
      where: {
        type: 'RADIOLOGY',
        clinicId,
        deletedAt: null,
        remarks: { contains: `ImagingRequest:${imagingRequestId}` },
      },
      orderBy: { issuedAt: 'desc' },
      select: { status: true },
    });
    if (!invoice || !['PAID', 'COVERED'].includes(invoice.status)) {
      throw new BadRequestException('Cet examen d’imagerie ne peut pas être programmé ou réalisé avant validation du paiement.');
    }
  }
}
