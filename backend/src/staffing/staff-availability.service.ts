import { BadRequestException, Injectable } from '@nestjs/common';
import { RoleSlug } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { formatAddress, hasAddress, PlaceAddressInput, placeOfService } from '../core/place-address';
import { UsersService } from '../users/users.service';

/** Why a member of staff cannot receive a patient right now. */
export type UnavailableReason = 'NOT_STAFF' | 'ON_LEAVE' | 'NOT_CLOCKED_IN' | 'LEFT' | 'OFF_SHIFT';
export type Availability = { available: boolean; reason?: UnavailableReason; label: string; shiftEndsAt?: Date | null };

const REASON_LABEL: Record<UnavailableReason, string> = {
  NOT_STAFF: 'aucun contrat actif',
  ON_LEAVE: 'en congé',
  NOT_CLOCKED_IN: 'absent (arrivée non pointée)',
  LEFT: 'parti (départ validé)',
  OFF_SHIFT: 'en repos ou dans un autre shift',
};

/** An arrival clocked more than this long ago without a departure is a forgotten clock-out, not a presence. */
const MAX_OPEN_ATTENDANCE_MS = 16 * 3_600_000;
/** An arrival may be clocked up to this long before the planned start of the shift. */
const EARLY_ARRIVAL_MS = 2 * 3_600_000;

/**
 * Who can receive a patient now. A member of staff is available when his or
 * her arrival is clocked today and not yet followed by a departure, no
 * approved leave covers today, and the planned shift covers the current time
 * (a manual schedule relies on the clock alone). Every orientation of a
 * patient (to a service, a physician, a nurse, the maternity) goes through
 * this rule: a patient is never sent to a service without staff, nor to
 * someone absent, resting or working another shift.
 */
@Injectable()
export class StaffAvailabilityService {
  constructor(private readonly prisma: PrismaService, private readonly users: UsersService) {}

  /** Availability of several users of one establishment, at `now`. */
  async availability(userIds: string[], clinicId: string, now = new Date()): Promise<Map<string, Availability>> {
    const ids = [...new Set(userIds.filter(Boolean))];
    const result = new Map<string, Availability>();
    if (!ids.length) return result;
    const employees = await this.prisma.employee.findMany({
      where: { userId: { in: ids }, clinicId, status: 'ACTIVE', user: { status: 'ACTIVE', deletedAt: null } },
      select: { id: true, userId: true, clinicId: true, shiftPattern: true, rotationAnchorAt: true, rotationDays: true, permanentShiftEndTime: true, permanentWorkDays: true },
    });
    const byUser = new Map(employees.map((employee) => [employee.userId as string, employee]));
    const employeeIds = employees.map((employee) => employee.id);
    const dayStart = new Date(now.getTime() - 24 * 3_600_000);
    const [leaves, attendances] = employeeIds.length
      ? await Promise.all([
          this.prisma.leaveRequest.findMany({
            where: { employeeId: { in: employeeIds }, status: 'APPROVED', startDate: { lte: now }, endDate: { gte: dayStart } },
            select: { employeeId: true, startDate: true, endDate: true },
          }),
          this.prisma.attendance.findMany({
            where: { employeeId: { in: employeeIds }, clockInAt: { not: null, gte: new Date(now.getTime() - MAX_OPEN_ATTENDANCE_MS) } },
            orderBy: { clockInAt: 'desc' },
            select: { employeeId: true, clockInAt: true, clockOutAt: true, plannedEndAt: true },
          }),
        ])
      : [[], []];

    for (const userId of ids) {
      const employee = byUser.get(userId);
      if (!employee) { result.set(userId, this.unavailable('NOT_STAFF')); continue; }
      // An approved leave covers whole days: its end date includes the whole day.
      const onLeave = leaves.some((leave) => leave.employeeId === employee.id && leave.startDate <= now && endOfDay(leave.endDate) >= now);
      if (onLeave) { result.set(userId, this.unavailable('ON_LEAVE')); continue; }
      const latest = attendances.find((attendance) => attendance.employeeId === employee.id);
      if (!latest) { result.set(userId, this.unavailable('NOT_CLOCKED_IN')); continue; }
      if (latest.clockOutAt && latest.clockOutAt <= now) { result.set(userId, this.unavailable('LEFT')); continue; }
      const planned = await this.users.resolvePlannedShift(employee, now);
      if (!planned && employee.shiftPattern !== 'MANUAL') { result.set(userId, this.unavailable('OFF_SHIFT')); continue; }
      // An arrival clocked well before this shift began belongs to an earlier shift (forgotten departure): not a presence now.
      if (planned && latest.clockInAt && latest.clockInAt.getTime() < planned.startAt.getTime() - EARLY_ARRIVAL_MS) { result.set(userId, this.unavailable('NOT_CLOCKED_IN')); continue; }
      result.set(userId, { available: true, label: 'en poste', shiftEndsAt: planned?.endAt ?? latest.plannedEndAt ?? null });
    }
    return result;
  }

  async isAvailable(userId: string, clinicId: string, now = new Date()) {
    return (await this.availability([userId], clinicId, now)).get(userId) ?? this.unavailable('NOT_STAFF');
  }

  /** Refuses an orientation towards someone who is not on duty now. */
  async assertAvailable(userId: string, clinicId: string, who: string, now = new Date()) {
    const state = await this.isAvailable(userId, clinicId, now);
    if (!state.available) {
      throw new BadRequestException(`${who} n’est pas disponible (${state.label}). Orientez le patient vers un soignant en poste.`);
    }
    return state;
  }

  /** Members of a catalogue service (staff and leads) who are on duty now. */
  /**
   * Where each catalogue service is: its own address, or the address of a
   * room attached to it (paramedical room, or room of the unit of that name).
   */
  async servicePlaces(clinicId: string, services: Array<{ id: string; name: string } & PlaceAddressInput>) {
    const places = new Map<string, PlaceAddressInput | null>();
    const unlocated = services.filter((service) => !hasAddress(service));
    for (const service of services) if (hasAddress(service)) places.set(service.id, service);
    if (!unlocated.length) return places;
    const located = { building: { not: null }, floor: { not: null } };
    const roomSelect = { building: true, floor: true, wing: true, location: true, name: true, number: true } as const;
    const [paramedicalRooms, units] = await Promise.all([
      this.prisma.room.findMany({ where: { paramedicalServiceId: { in: unlocated.map((service) => service.id) }, ...located }, orderBy: { number: 'asc' }, select: { ...roomSelect, paramedicalServiceId: true } }),
      this.prisma.serviceUnit.findMany({
        where: { clinicId, deletedAt: null, OR: unlocated.map((service) => ({ name: { equals: service.name, mode: 'insensitive' as const } })) },
        select: { name: true, rooms: { where: located, orderBy: { number: 'asc' }, select: roomSelect } },
      }),
    ]);
    for (const service of unlocated) {
      const own = paramedicalRooms.filter((room) => room.paramedicalServiceId === service.id);
      const unitRooms = units.filter((unit) => unit.name.toLowerCase() === service.name.toLowerCase()).flatMap((unit) => unit.rooms);
      places.set(service.id, placeOfService(service, [...own, ...unitRooms]));
    }
    return places;
  }

  async availableStaffOfService(serviceId: string, clinicId: string, now = new Date()) {
    const service = await this.prisma.service.findFirst({
      where: { id: serviceId, clinicId },
      select: { id: true, name: true, building: true, floor: true, wing: true, location: true, staff: { where: { actif: true }, select: { userId: true } }, responsables: { where: { actif: true }, select: { userId: true } } },
    });
    if (!service) return { service: null, place: null, members: [] as string[], available: [] as string[] };
    const place = (await this.servicePlaces(clinicId, [service])).get(service.id) ?? null;
    const members = [...new Set([...service.staff, ...service.responsables].map((item) => item.userId))];
    const states = await this.availability(members, clinicId, now);
    return { service, place, address: place ? formatAddress(place) : null, members, available: members.filter((id) => states.get(id)?.available) };
  }

  /** Refuses sending a patient to a service that has nobody on duty. */
  async assertServiceStaffed(serviceId: string, clinicId: string, now = new Date()) {
    const { service, place, members, available } = await this.availableStaffOfService(serviceId, clinicId, now);
    if (!service) throw new BadRequestException('Service introuvable dans cet établissement.');
    if (!place) throw new BadRequestException(`Le service « ${service.name} » n’a aucune salle avec une adresse précise (bâtiment et niveau) : ajoutez-lui une salle dans Administration > Salles avant d’y orienter un patient.`);
    if (!members.length) throw new BadRequestException(`Le service « ${service.name} » n’a aucun personnel affecté : le patient ne peut pas y être orienté.`);
    if (!available.length) throw new BadRequestException(`Personne n’est en poste en ce moment au service « ${service.name} » (absents, en repos ou dans un autre shift).`);
    return available;
  }

  /** Users of a role who are on duty now (e.g. nurses for the triage queue). */
  async availableWithRole(roles: RoleSlug[], clinicId: string, now = new Date(), extraUserIds: string[] = []) {
    const users = await this.prisma.user.findMany({
      where: { clinicId, status: 'ACTIVE', deletedAt: null, OR: [{ primaryRole: { in: roles } }, { roles: { some: { active: true, role: { slug: { in: roles } } } } }] },
      select: { id: true },
      take: 1000,
    });
    const ids = [...new Set([...users.map((user) => user.id), ...extraUserIds])];
    const states = await this.availability(ids, clinicId, now);
    return ids.filter((id) => states.get(id)?.available);
  }

  private unavailable(reason: UnavailableReason): Availability {
    return { available: false, reason, label: REASON_LABEL[reason] };
  }
}

function endOfDay(date: Date) {
  const end = new Date(date);
  end.setUTCHours(23, 59, 59, 999);
  return end;
}
