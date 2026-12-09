import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { addressPatch, optionalAddress, PlaceAddress } from '../core/place-address';
import { ServiceCategory } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PUBLIC_USER_SELECT } from '../core/public-user-select';
import { ClinicContextService } from '../core/clinic-context.service';
import { CreateServiceDto } from './dto/create-service.dto';
import { UpdateServiceDto } from './dto/update-service.dto';
import { categoryForDepartmentType } from './service-category.policy';

const PARAMEDICAL_KEYWORDS = [
  'radiologie',
  'laboratoire',
  'dialyse',
  'scanner',
  'imagerie',
  'irm',
  'échographie',
  'echographie',
  'mammographie',
  'pathologie',
  'anatomie',
  'nucleaire',
  'nucléaire',
  'endoscopie',
  'paramedical',
  'paramédical',
];

const isParamedicalServiceName = (name: string) => {
  if (!name) return false;
  const normalized = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

  return PARAMEDICAL_KEYWORDS.some((keyword) => normalized.includes(keyword));
};

/** Administrative units organise care but are never billable or selectable as
 * patient-facing services. This name check is accent/case insensitive and is
 * complemented by the DepartmentType check below. */
const isAdministrativeServiceName = (name: string) => {
  const normalized = String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  return ['reception', 'accueil', 'caisse', 'cashier', 'finance', 'comptabilite', 'administration', 'gestion', 'secretariat'].some((keyword) => normalized.includes(keyword));
};

const isReceptionAdministrativeUnitName = (name: string) => {
  const normalized = String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  return ['reception', 'accueil', 'caisse', 'cashier', 'finance', 'comptabilite', 'secretariat'].some((keyword) => normalized === keyword);
};

@Injectable()
export class ServicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clinicContext: ClinicContextService,
  ) {}

  private requireClinic(actorId?: string) {
    return this.clinicContext.requireOperationalActor({ userId: actorId });
  }

  async create(data: CreateServiceDto & { departmentId?: string }, actorId?: string) {
    const actor = await this.requireClinic(actorId);
    const isParamedical = data.isParamedical !== undefined
      ? data.isParamedical
      : isParamedicalServiceName(data.name);

    const { departmentId } = data;
    let category = data.category;
    if (departmentId) {
      const department = await this.prisma.department.findFirst({
        where: { id: departmentId, clinicId: actor.clinicId, deletedAt: null },
        select: { id: true, type: true },
      });
      if (!department) throw new NotFoundException('Département introuvable dans cet établissement.');
      const departmentCategory = categoryForDepartmentType(department.type);
      if (category && category !== departmentCategory) {
        throw new BadRequestException('La catégorie doit correspondre au type du département sélectionné.');
      }
      category = departmentCategory;
    }
    if (!category) {
      throw new BadRequestException('Choisissez une catégorie métier pour ce service sans département.');
    }
    const existing = await this.prisma.service.findFirst({
      where: { name: { equals: data.name.trim(), mode: 'insensitive' }, clinicId: actor.clinicId },
    });
    if (existing?.active) {
      throw new BadRequestException('Un service actif porte déjà ce nom.');
    }
    // Services that were deactivated during a configuration removal are revived
    // instead of causing a uniqueness error. Their clinical invoice history stays intact.
    // The precise address is given with each room; a service may still carry one.
    const address = optionalAddress(data);
    const serviceData = {
      ...(address ?? {}),
      name: data.name.trim(),
      description: data.description?.trim() || null,
      active: data.active ?? true,
      isParamedical,
      category,
    };
    const svc = existing
      ? await this.prisma.service.update({ where: { id: existing.id }, data: { ...serviceData, active: true } })
      : await this.prisma.service.create({ data: { ...serviceData, clinicId: actor.clinicId } });

    if (departmentId) {
      // A service and the unit that routes it must be created as one logical
      // operation. Do not hide a failed synchronization: an orphan service
      // could otherwise be billed with no deterministic destination.
      await this.ensureServiceUnitForDepartment(
        svc.name,
        departmentId,
        actor.clinicId,
        category,
        address ?? undefined,
      );
    }

    return svc;
  }

  /** A receptionist may configure only the internal reception units, never a
   * patient-facing/clinical service and never a tariff. */
  async createReceptionAdministrativeUnit(data: { name?: string; description?: string }, actorId?: string) {
    const actor = await this.requireClinic(actorId);
    const name = String(data?.name || '').trim();
    if (!isReceptionAdministrativeUnitName(name)) {
      throw new BadRequestException('La réception peut uniquement créer ou réactiver une unité interne : Réception, Accueil, Caisse, Finance ou Secrétariat.');
    }
    const department = await this.prisma.department.findFirst({
      where: { clinicId: actor.clinicId, deletedAt: null, type: 'ADMINISTRATION' },
      select: { id: true },
    });
    if (!department) throw new BadRequestException('Le département Administration & Gestion doit être créé par l’administrateur avant cette action.');

    const existing = await this.prisma.service.findFirst({ where: { clinicId: actor.clinicId, name: { equals: name, mode: 'insensitive' } } });
    const service = existing
      ? await this.prisma.service.update({ where: { id: existing.id }, data: { active: true, description: data.description?.trim() || existing.description, isParamedical: false, category: ServiceCategory.ADMINISTRATION } })
      : await this.prisma.service.create({ data: { clinicId: actor.clinicId, name, description: data.description?.trim() || null, active: true, isParamedical: false, category: ServiceCategory.ADMINISTRATION } });

    await this.prisma.serviceUnit.upsert({
      where: { departmentId_name: { departmentId: department.id, name } },
      update: { active: true, deletedAt: null, category: ServiceCategory.ADMINISTRATION },
      create: { departmentId: department.id, clinicId: actor.clinicId, name, active: true, category: ServiceCategory.ADMINISTRATION },
    });
    await this.prisma.serviceTarif.updateMany({ where: { serviceId: service.id, actif: true }, data: { actif: false, dateFin: new Date() } });
    return service;
  }

  /** Reception owns only the two admission fees.  The server fixes both
   * business identities so a forged client cannot create a third clinical
   * service or alter any unrelated tariff. */
  async setReceptionAdmissionFee(data: { kind?: string; price?: number | string; description?: string }, actorId?: string) {
    const actor = await this.requireClinic(actorId);
    const kind = String(data?.kind || '').toUpperCase();
    const definition = kind === 'SPECIALIST'
      ? { name: 'Consultation specialiste - Reception', label: 'Frais d’admission – consultation spécialiste' }
      : kind === 'GENERAL'
        ? { name: 'Consultation generale - Reception', label: 'Frais d’admission – consultation générale' }
        : null;
    if (!definition) throw new BadRequestException('Type de frais invalide. Choisissez GENERAL ou SPECIALIST.');
    const price = Number(data?.price);
    if (!Number.isFinite(price) || price <= 0) throw new BadRequestException('Le tarif d’admission doit être un montant CDF supérieur à zéro.');

    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.service.findFirst({ where: { clinicId: actor.clinicId, name: { equals: definition.name, mode: 'insensitive' } } });
      const service = existing
        ? await tx.service.update({ where: { id: existing.id }, data: { active: true, description: data.description?.trim() || definition.label, isParamedical: false, category: ServiceCategory.CONSULTATION } })
        : await tx.service.create({ data: { clinicId: actor.clinicId, name: definition.name, description: data.description?.trim() || definition.label, active: true, isParamedical: false, category: ServiceCategory.CONSULTATION } });
      await tx.serviceTarif.updateMany({ where: { serviceId: service.id, actif: true }, data: { actif: false, dateFin: new Date() } });
      const tarif = await tx.serviceTarif.create({ data: { serviceId: service.id, prix: price, actif: true } });
      return { kind, service, tarif };
    });
  }

  async findAll(actorId?: string) {
    const actor = await this.requireClinic(actorId);
    const [services, serviceUnits] = await Promise.all([
      this.prisma.service.findMany({
      where: { clinicId: actor.clinicId, active: true },
      include: {
        tarifs: { where: { actif: true }, orderBy: { dateDebut: 'desc' } },
        responsables: { where: { actif: true, user: { clinicId: actor.clinicId } }, include: { user: { select: PUBLIC_USER_SELECT } } },
        staff: { where: { actif: true, user: { clinicId: actor.clinicId } }, include: { user: { select: PUBLIC_USER_SELECT } } },
      },
      orderBy: { name: 'asc' },
      }),
      this.prisma.serviceUnit.findMany({ where: { clinicId: actor.clinicId, active: true, deletedAt: null }, include: { department: true } }),
    ]);
    const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
    return services.map((service) => {
      const unit = serviceUnits.find((item) => normalize(item.name) === normalize(service.name));
      return {
        ...service,
        departmentId: unit?.departmentId || null,
        department: unit?.department || null,
      };
    });
  }

  async findOne(id: string, actorId?: string) {
    const actor = await this.requireClinic(actorId);
    const svc = await this.prisma.service.findFirst({
      where: { id, clinicId: actor.clinicId },
      include: {
        tarifs: true,
        responsables: { where: { user: { clinicId: actor.clinicId } }, include: { user: { select: PUBLIC_USER_SELECT } } },
        staff: { where: { user: { clinicId: actor.clinicId } }, include: { user: { select: PUBLIC_USER_SELECT } } },
      },
    });
    if (!svc) throw new NotFoundException('Service introuvable');
    const serviceUnit = await this.prisma.serviceUnit.findFirst({
      where: { name: { equals: svc.name, mode: 'insensitive' }, clinicId: actor.clinicId },
      include: { department: true },
    });
    return {
      ...svc,
      departmentId: serviceUnit?.departmentId || null,
      department: serviceUnit?.department || null,
    };
  }

  async update(id: string, dto: UpdateServiceDto, actorId?: string) {
    const actor = await this.requireClinic(actorId);
    const existing = await this.findOne(id, actor.id);
    if (dto.category && existing.department?.type) {
      const expectedCategory = categoryForDepartmentType(
        existing.department.type,
      );
      if (dto.category !== expectedCategory) {
        throw new BadRequestException(
          'La catégorie doit correspondre au type du département associé.',
        );
      }
    }
    const address = addressPatch(dto);
    const updateData: { name?: string; description?: string | null; active?: boolean; isParamedical?: boolean; category?: ServiceCategory } & Partial<PlaceAddress> = {
      ...address,
      ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
      ...(dto.description !== undefined ? { description: dto.description?.trim() || null } : {}),
      ...(dto.active !== undefined ? { active: dto.active } : {}),
      ...(dto.category !== undefined ? { category: dto.category } : {}),
    };
    if (dto.isParamedical !== undefined) {
      updateData.isParamedical = dto.isParamedical;
    } else if (dto.name) {
      updateData.isParamedical = isParamedicalServiceName(dto.name);
    }
    const updated = await this.prisma.service.update({ where: { id }, data: updateData });
    // The unit routing the service keeps the same address.
    if (Object.keys(address).length) await this.prisma.serviceUnit.updateMany({ where: { clinicId: actor.clinicId, name: { equals: existing.name, mode: 'insensitive' } }, data: address });
    return updated;
  }

  async remove(id: string, actorId?: string) {
    const actor = await this.requireClinic(actorId);
    const service = await this.prisma.service.findFirst({ where: { id, clinicId: actor.clinicId } });
    if (!service) {
      throw new NotFoundException('Service introuvable');
    }

    await this.prisma.service.update({
      where: { id },
      data: { active: false },
    });

    return { success: true, id };
  }

  async addTarif(
    dto: { serviceId: string; prix: number | string; dateDebut?: string | Date },
    actorId?: string,
  ) {
    const actor = await this.requireClinic(actorId);
    const price = Number(dto.prix);
    if (!Number.isFinite(price) || price <= 0) throw new BadRequestException('Le prix doit être supérieur à zéro.');
    const service = await this.prisma.service.findFirst({
      where: { id: dto.serviceId, clinicId: actor.clinicId },
      select: { id: true, name: true },
    });
    if (!service) throw new NotFoundException('Service introuvable');
    const normalizedName = service.name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();
    const serviceUnit = await this.prisma.serviceUnit.findFirst({
      where: { name: { equals: service.name, mode: 'insensitive' }, clinicId: actor.clinicId, deletedAt: null },
      include: { department: { select: { type: true, name: true } } },
    });
    const isAdministrativeDepartment = serviceUnit?.department?.type === 'ADMINISTRATION'
      || isAdministrativeServiceName(serviceUnit?.department?.name || '');
    if (isAdministrativeServiceName(normalizedName) || isAdministrativeDepartment) {
      throw new BadRequestException(
        'Une unité administrative (réception, caisse, finance ou gestion) est interne et ne peut jamais recevoir un tarif patient.',
      );
    }
    return this.prisma.serviceTarif.create({
      data: {
        serviceId: service.id,
        prix: price,
        dateDebut: dto.dateDebut ? new Date(dto.dateDebut) : new Date(),
      },
    });
  }

  private async ensureDepartmentForService(_serviceName: string) {
    // Automatic department creation is disabled for services.
    // Departments must be created and linked manually by administrators.
    return;
  }

  private async ensureServiceUnitForDepartment(serviceName: string, departmentId: string, clinicId: string, category: ServiceCategory, address?: PlaceAddress) {
    await this.prisma.serviceUnit.upsert({
      where: {
        departmentId_name: {
          departmentId,
          name: serviceName,
        },
      },
      update: { category, ...(address ?? {}) },
      create: {
        name: serviceName,
        departmentId,
        clinicId,
        ...(address ?? { location: null }),
        contactNumber: null,
        active: true,
        category,
      },
    });
  }

  async addResponsables(
    items: {
      serviceId: string;
      userId: string;
      principal?: boolean;
    }[],
    actorId?: string,
  ) {
    const actor = await this.requireClinic(actorId);
    const created = [];

    const allowedChiefRoles = [
      'PHYSICIAN',
      'SURGEON',
      'RADIOLOGIST',
      'RADIOLOGY_TECHNICIAN',
      'ANESTHESIOLOGIST',
      'LAB_TECHNICIAN',
      'LAB_MANAGER',
      'PHARMACIST',
      'NURSE',
      'RECEPTIONIST',
      'CASHIER',
    ];

    for (const it of items) {

      const [service, user] = await Promise.all([
        this.prisma.service.findFirst({ where: { id: it.serviceId, clinicId: actor.clinicId }, select: { id: true } }),
        this.prisma.user.findFirst({ where: { id: it.userId, clinicId: actor.clinicId, status: 'ACTIVE', deletedAt: null } }),
      ]);

      if (!service) throw new NotFoundException('Service introuvable dans cet établissement.');

      if (!user) {
        throw new NotFoundException(
          'Utilisateur introuvable',
        );
      }

      if (
        user.primaryRole &&
        !allowedChiefRoles.includes(
          user.primaryRole,
        )
      ) {
        throw new BadRequestException(
          'Cet utilisateur ne peut pas être responsable de service',
        );
      }

      const existing = await this.prisma.serviceResponsable.findFirst({
        where: {
          serviceId: it.serviceId,
          userId: it.userId,
        },
      });

      const rec = existing
        ? await this.prisma.serviceResponsable.update({
            where: { id: existing.id },
            data: {
              principal: !!it.principal,
              actif: true,
            },
          })
        : await this.prisma.serviceResponsable.create({
            data: {
              serviceId: it.serviceId,
              userId: it.userId,
              principal: !!it.principal,
              actif: true,
            },
          });

      created.push(rec);
    }

    return created;
  }

  async addStaff(
    items: Array<{ serviceId: string; userId: string; roleInService?: string }>,
    actorId?: string,
  ) {
    const actor = await this.requireClinic(actorId);
    const created = [];

    const allowedRoles = [
      'PHYSICIAN',
      'SURGEON',
      'NURSE',
      'RADIOLOGIST',
      'RADIOLOGY_TECHNICIAN',
      'LAB_TECHNICIAN',
      'LAB_MANAGER',
      'ANESTHESIOLOGIST',
      'PHARMACIST',
      'ADMIN',
      'RECEPTIONIST',
      'CASHIER',
    ];

    for (const item of items) {

      const [service, user] = await Promise.all([
        this.prisma.service.findFirst({ where: { id: item.serviceId, clinicId: actor.clinicId }, select: { id: true } }),
        this.prisma.user.findFirst({ where: { id: item.userId, clinicId: actor.clinicId, status: 'ACTIVE', deletedAt: null } }),
      ]);

      if (!service) throw new NotFoundException('Service introuvable dans cet établissement.');

      if (!user) {
        throw new NotFoundException(
          'Utilisateur introuvable',
        );
      }

      if (
        user.primaryRole &&
        !allowedRoles.includes(user.primaryRole)
      ) {
        throw new BadRequestException(
          'Rôle non autorisé dans un service médical'
        );
      }

      await this.prisma.serviceStaff.updateMany({
        where: {
          userId: item.userId,
          serviceId: { not: item.serviceId },
          service: { clinicId: actor.clinicId },
          actif: true,
        },
        data: { actif: false },
      });

      const staff = await this.prisma.serviceStaff.upsert({
        where: {
          serviceId_userId: {
            serviceId: item.serviceId,
            userId: item.userId,
          },
        },
        create: {
          serviceId: item.serviceId,
          userId: item.userId,
          roleInService: item.roleInService,
          actif: true,
        },
        update: {
          roleInService: item.roleInService,
          actif: true,
        },
      });

      created.push(staff);
    }

    return created;
  }
}
