import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { ForbiddenException } from '@nestjs/common';
import { BedStatus, DepartmentType, PrismaClient, RoleSlug, ServiceCategory } from '@prisma/client';
import { ClinicContextService } from '../../src/core/clinic-context.service';
import { IndicatorsService } from '../../src/indicators/indicators.service';

const databaseUrl = process.env.TEST_DATABASE_URL;

test('PostgreSQL : tableau des lits et indicateurs de la direction (occupation, DMS, mortalité, recettes)', { skip: !databaseUrl }, async () => {
  if (!databaseUrl) return;
  const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  const indicators = new IndicatorsService(prisma as never, new ClinicContextService(prisma as never));
  const suffix = randomUUID().slice(0, 10);
  try {
    const clinic = await prisma.clinic.create({ data: { name: `Indicateurs ${suffix}`, timezone: 'Africa/Lubumbashi' } });
    const clinicId = clinic.id;
    const user = (role: RoleSlug, name: string) => prisma.user.create({ data: { clinicId, primaryRole: role, email: `${name}-${suffix}@e2e.local`, username: `${name}-${suffix}`, displayName: name, firstName: name, lastName: 'E2E', passwordHash: 'x' } });
    const admin = await user(RoleSlug.ADMIN, 'dg');
    const cashier = await user(RoleSlug.CASHIER, 'caisse');
    const department = await prisma.department.create({ data: { clinicId, name: `Médecine ${suffix}`, code: `MED-${suffix}`, type: DepartmentType.MEDICAL } });
    const unit = await prisma.serviceUnit.create({ data: { clinicId, departmentId: department.id, name: 'Médecine interne', category: ServiceCategory.CONSULTATION } });
    const room = await prisma.room.create({ data: { serviceUnitId: unit.id, number: `IND-${suffix}`, name: 'Salle A' } });
    const beds = await Promise.all([1, 2].map((n) => prisma.bed.create({ data: { roomId: room.id, code: `L${n}-${suffix}`, status: BedStatus.FREE } })));
    const patient = (name: string) => prisma.patient.create({ data: { clinicId, firstName: name, lastName: suffix, gender: 'M', dateOfBirth: new Date('1970-01-01') } });
    const [a, b] = [await patient('A'), await patient('B')];
    const from = new Date('2026-11-01T00:00:00Z'); const to = new Date('2026-11-11T00:00:00Z');
    // A: 4 days, discharged alive. B: in from day 5, died on day 9.
    await prisma.hospitalization.create({ data: { clinicId, patientId: a.id, serviceUnitId: unit.id, admissionReason: 'Paludisme', admittedAt: new Date('2026-11-01T00:00:00Z'), dischargedAt: new Date('2026-11-05T00:00:00Z'), status: 'DISCHARGED' } });
    const stayB = await prisma.hospitalization.create({ data: { clinicId, patientId: b.id, serviceUnitId: unit.id, admissionReason: 'AVC', admittedAt: new Date('2026-11-05T00:00:00Z'), dischargedAt: new Date('2026-11-09T00:00:00Z'), status: 'DISCHARGED' } });
    await prisma.patientDeathRecord.create({ data: { clinicId, patientId: b.id, occurredAt: new Date('2026-11-09T00:00:00Z'), status: 'CERTIFIED' } });
    await prisma.invoice.create({ data: { clinicId, patientId: a.id, type: 'ADMISSION_FEE', totalAmount: 100000, balanceDue: 40000, issuedAt: new Date('2026-11-03T00:00:00Z'), payments: { create: { clinicId, amount: 60000, method: 'CASH', paidAt: new Date('2026-11-03T00:00:00Z') } } } });

    await assert.rejects(() => indicators.indicators({}, { userId: cashier.id }), ForbiddenException);
    const result = await indicators.indicators({ from: from.toISOString(), to: to.toISOString() }, { userId: admin.id });
    assert.equal(result.hospital.beds, 2);
    assert.equal(result.hospital.patientDays, 8);
    assert.equal(result.hospital.occupancy, 40);
    assert.equal(result.hospital.averageLengthOfStay, 4);
    assert.equal(result.hospital.inHospitalDeaths, 1);
    assert.equal(result.hospital.discharges, 1);
    assert.equal(result.hospital.mortality, 50);
    assert.equal(result.revenue.invoiced, 100000);
    assert.equal(result.revenue.collected, 60000);
    assert.equal(result.revenue.collectionRate, 60);

    await prisma.hospitalization.update({ where: { id: stayB.id }, data: { dischargedAt: null, status: 'ADMITTED' } });
    await prisma.bed.update({ where: { id: beds[0].id }, data: { status: BedStatus.OCCUPIED, hospitalizationId: stayB.id } });
    const board = await indicators.bedBoard({ userId: admin.id });
    assert.equal(board.totals.beds, 2);
    assert.equal(board.totals.OCCUPIED, 1);
    assert.equal(board.occupancy, 50);
  } finally {
    await prisma.$disconnect();
  }
});
