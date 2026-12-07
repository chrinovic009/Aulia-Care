import { Controller, Get, Request, UseGuards } from '@nestjs/common';
import { RoleSlug } from '@prisma/client';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { AuthenticatedActor, ClinicContextService } from '../core/clinic-context.service';
import { PrismaService } from '../prisma/prisma.service';
import { StaffAvailabilityService } from './staff-availability.service';
import { formatAddress, hasAddress } from '../core/place-address';

type Authed = { user?: AuthenticatedActor };
const ORIENTING_ROLES = ['RECEPTIONIST', 'NURSE', 'PHYSICIAN', 'MIDWIFE', 'ADMIN', 'SUPER_ADMIN', 'SURGEON', 'ANESTHESIOLOGIST'] as const;

/**
 * What the screens need to never propose an unavailable destination: the
 * services with somebody on duty and the physicians on duty, with the reason
 * when they are not.
 */
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...ORIENTING_ROLES)
@Controller('staffing')
export class StaffingController {
  constructor(
    private readonly availability: StaffAvailabilityService,
    private readonly clinicContext: ClinicContextService,
    private readonly prisma: PrismaService,
  ) {}

  @Get('services')
  async services(@Request() req: Authed) {
    const actor = await this.clinicContext.requireOperationalActor(req.user);
    const services = await this.prisma.service.findMany({
      where: { clinicId: actor.clinicId, active: true },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, building: true, floor: true, wing: true, location: true, staff: { where: { actif: true }, select: { userId: true } }, responsables: { where: { actif: true }, select: { userId: true } } },
    });
    const members = new Map(services.map((service) => [service.id, [...new Set([...service.staff, ...service.responsables].map((item) => item.userId))]]));
    const states = await this.availability.availability([...members.values()].flat(), actor.clinicId);
    return services.map((service) => {
      const ids = members.get(service.id) ?? [];
      const onDuty = ids.filter((id) => states.get(id)?.available).length;
      const address = formatAddress(service);
      const located = hasAddress(service);
      return { id: service.id, name: service.name, address, staff: ids.length, onDuty, available: onDuty > 0 && located, reason: !located ? 'Adresse du service à compléter' : ids.length === 0 ? 'Aucun personnel affecté' : onDuty === 0 ? 'Personne en poste en ce moment' : null };
    });
  }

  @Get('physicians')
  async physicians(@Request() req: Authed) {
    const actor = await this.clinicContext.requireOperationalActor(req.user);
    const physicians = await this.prisma.user.findMany({
      where: { clinicId: actor.clinicId, status: 'ACTIVE', deletedAt: null, OR: [{ primaryRole: RoleSlug.PHYSICIAN }, { roles: { some: { active: true, role: { slug: RoleSlug.PHYSICIAN } } } }] },
      orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
      select: { id: true, displayName: true, firstName: true, lastName: true, specialty: true },
    });
    const states = await this.availability.availability(physicians.map((item) => item.id), actor.clinicId);
    return physicians.map((physician) => {
      const state = states.get(physician.id);
      return { ...physician, available: Boolean(state?.available), availability: state?.label ?? 'indisponible', shiftEndsAt: state?.shiftEndsAt ?? null };
    });
  }
}
