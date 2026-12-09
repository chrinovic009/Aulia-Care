import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { PrismaClient, RoleSlug, ServiceCategory } from '@prisma/client';
import { StaffAvailabilityService } from '../../src/staffing/staff-availability.service';
import { UsersService } from '../../src/users/users.service';

const databaseUrl = process.env.TEST_DATABASE_URL;

test('PostgreSQL : un patient n’est jamais orienté vers un service sans personnel ni vers un soignant absent, en repos ou dans un autre shift', { skip: !databaseUrl }, async () => {
  if (!databaseUrl) return;
  const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  const availability = new StaffAvailabilityService(prisma as never, new UsersService(prisma as never));
  const suffix = randomUUID().slice(0, 10);
  let clinicId: string | undefined;
  try {
    const clinic = await prisma.clinic.create({ data: { name: `Garde ${suffix}`, timezone: 'Africa/Lubumbashi', dayShiftStart: '07:30', dayShiftEnd: '17:30' } });
    clinicId = clinic.id;
    const person = async (name: string, shiftPattern: 'MANUAL' | 'PERMANENT_DAY' = 'MANUAL') => {
      const user = await prisma.user.create({ data: { clinicId: clinic.id, primaryRole: RoleSlug.PHYSICIAN, email: `${name}-${suffix}@e2e.local`, username: `${name}-${suffix}`, displayName: name, firstName: name, lastName: 'E2E', passwordHash: 'x' } });
      const employee = await prisma.employee.create({ data: { clinicId: clinic.id, userId: user.id, firstName: name, lastName: 'E2E', shiftPattern } });
      return { user, employee };
    };
    // 10:00 in Lubumbashi (08:00 UTC): inside the day shift.
    const now = new Date('2026-12-02T08:00:00Z');
    const hour = 3_600_000;

    const onDuty = await person('present');
    await prisma.attendance.create({ data: { employeeId: onDuty.employee.id, clockInAt: new Date(now.getTime() - 2 * hour), status: 'PRESENT' } });
    const absent = await person('absent');
    const left = await person('parti');
    await prisma.attendance.create({ data: { employeeId: left.employee.id, clockInAt: new Date(now.getTime() - 3 * hour), clockOutAt: new Date(now.getTime() - hour), status: 'PRESENT' } });
    const onLeave = await person('conge');
    await prisma.attendance.create({ data: { employeeId: onLeave.employee.id, clockInAt: new Date(now.getTime() - hour), status: 'PRESENT' } });
    await prisma.leaveRequest.create({ data: { employeeId: onLeave.employee.id, leaveType: 'ANNUAL', startDate: new Date('2026-12-01T00:00:00Z'), endDate: new Date('2026-12-02T00:00:00Z'), status: 'APPROVED', days: 2 } });
    const dayWorker = await person('jour', 'PERMANENT_DAY');
    // 02:00 at night: a day worker whose arrival was left open is resting, not on duty.
    const night = new Date('2026-12-02T00:00:00Z');
    await prisma.attendance.create({ data: { employeeId: dayWorker.employee.id, clockInAt: new Date(night.getTime() - 3 * hour), status: 'PRESENT' } });
    const outsider = await prisma.user.create({ data: { clinicId: clinic.id, primaryRole: RoleSlug.PHYSICIAN, email: `x-${suffix}@e2e.local`, username: `x-${suffix}`, displayName: 'x', firstName: 'x', lastName: 'E2E', passwordHash: 'x' } });

    const states = await availability.availability([onDuty.user.id, absent.user.id, left.user.id, onLeave.user.id, outsider.id], clinic.id, now);
    assert.equal(states.get(onDuty.user.id)?.available, true);
    assert.equal(states.get(absent.user.id)?.reason, 'NOT_CLOCKED_IN');
    assert.equal(states.get(left.user.id)?.reason, 'LEFT');
    assert.equal(states.get(onLeave.user.id)?.reason, 'ON_LEAVE');
    assert.equal(states.get(outsider.id)?.reason, 'NOT_STAFF');
    assert.equal((await availability.isAvailable(dayWorker.user.id, clinic.id, night)).reason, 'OFF_SHIFT');
    await assert.rejects(() => availability.assertAvailable(absent.user.id, clinic.id, 'Le médecin choisi', now), /n’est pas disponible \(absent/);

    // Services: no staff at all, staff nobody on duty, staff on duty.
    const empty = await prisma.service.create({ data: { clinicId: clinic.id, name: `Vide ${suffix}`, building: 'A', floor: '1', category: ServiceCategory.OTHER_CLINICAL } });
    const resting = await prisma.service.create({ data: { clinicId: clinic.id, name: `Repos ${suffix}`, building: 'A', floor: '1', category: ServiceCategory.OTHER_CLINICAL, staff: { create: [{ userId: absent.user.id }, { userId: left.user.id }] } } });
    const staffed = await prisma.service.create({ data: { clinicId: clinic.id, name: `Garde ${suffix}`, building: 'A', floor: '1', category: ServiceCategory.OTHER_CLINICAL, staff: { create: [{ userId: absent.user.id }, { userId: onDuty.user.id }] } } });
    await assert.rejects(() => availability.assertServiceStaffed(empty.id, clinic.id, now), /aucun personnel affecté/);
    const nowhere = await prisma.service.create({ data: { clinicId: clinic.id, name: `Sans adresse ${suffix}`, category: ServiceCategory.OTHER_CLINICAL, staff: { create: [{ userId: onDuty.user.id }] } } });
    await assert.rejects(() => availability.assertServiceStaffed(nowhere.id, clinic.id, now), /adresse précise/);
    // The address is given with the rooms: a located room attached to the service is enough.
    const department = await prisma.department.create({ data: { clinicId: clinic.id, name: `Labo ${suffix}`, code: `L-${suffix}`, type: 'LABORATORY' } });
    const unit = await prisma.serviceUnit.create({ data: { clinicId: clinic.id, departmentId: department.id, name: `Unité ${suffix}`, category: ServiceCategory.LABORATORY } });
    await prisma.room.create({ data: { number: `S-${suffix}`, name: 'Prélèvements', kind: 'PARAMEDICAL', serviceUnitId: unit.id, paramedicalServiceId: nowhere.id, building: 'C', floor: '2' } });
    assert.match((await availability.availableStaffOfService(nowhere.id, clinic.id, now)).address ?? '', /Bâtiment C · Niveau 2 — Prélèvements · salle S-/);
    assert.deepEqual(await availability.assertServiceStaffed(nowhere.id, clinic.id, now), [onDuty.user.id]);
    await assert.rejects(() => availability.assertServiceStaffed(resting.id, clinic.id, now), /Personne n’est en poste/);
    assert.deepEqual(await availability.assertServiceStaffed(staffed.id, clinic.id, now), [onDuty.user.id]);
    assert.deepEqual(await availability.availableWithRole([RoleSlug.PHYSICIAN], clinic.id, now), [onDuty.user.id]);
  } finally {
    if (clinicId) {
      await prisma.room.deleteMany({ where: { serviceUnit: { clinicId } } }).catch(() => undefined);
      await prisma.serviceUnit.deleteMany({ where: { clinicId } }).catch(() => undefined);
      await prisma.department.deleteMany({ where: { clinicId } }).catch(() => undefined);
      await prisma.serviceStaff.deleteMany({ where: { service: { clinicId } } }).catch(() => undefined);
      await prisma.service.deleteMany({ where: { clinicId } }).catch(() => undefined);
      await prisma.leaveRequest.deleteMany({ where: { employee: { clinicId } } }).catch(() => undefined);
      await prisma.attendance.deleteMany({ where: { employee: { clinicId } } }).catch(() => undefined);
      await prisma.employee.deleteMany({ where: { clinicId } }).catch(() => undefined);
      await prisma.user.deleteMany({ where: { clinicId } }).catch(() => undefined);
      await prisma.clinic.delete({ where: { id: clinicId } }).catch(() => undefined);
    }
    await prisma.$disconnect();
  }
});
