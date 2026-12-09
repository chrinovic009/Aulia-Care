import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { BadRequestException } from '@nestjs/common';
import { PrismaClient, RoleSlug } from '@prisma/client';
import { ClinicContextService } from '../../src/core/clinic-context.service';
import { SnisService } from '../../src/snis/snis.service';

const databaseUrl = process.env.TEST_DATABASE_URL;

test('PostgreSQL : rapport SNIS mensuel et export DHIS2', { skip: !databaseUrl }, async () => {
  if (!databaseUrl) return;
  const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  const snis = new SnisService(prisma as never, new ClinicContextService(prisma as never));
  const suffix = randomUUID().slice(0, 10);
  try {
    const clinic = await prisma.clinic.create({ data: { name: `SNIS ${suffix}`, timezone: 'Africa/Lubumbashi' } });
    const clinicId = clinic.id;
    const director = await prisma.user.create({ data: { clinicId, primaryRole: RoleSlug.MEDICAL_DIRECTOR, email: `md-${suffix}@e2e.local`, username: `md-${suffix}`, displayName: 'md', firstName: 'Md', lastName: 'E2E', passwordHash: 'x' } });
    const child = await prisma.patient.create({ data: { clinicId, firstName: 'Enfant', lastName: suffix, gender: 'F', dateOfBirth: new Date('2026-05-01T00:00:00Z') } });
    const adult = await prisma.patient.create({ data: { clinicId, firstName: 'Adulte', lastName: suffix, gender: 'M', dateOfBirth: new Date('1980-05-01T00:00:00Z') } });
    const at = new Date('2026-11-10T09:00:00Z');
    const consult = async (patientId: string, createdAt: Date, encounterType: 'OUTPATIENT' | 'EMERGENCY' = 'OUTPATIENT') => {
      const appointment = await prisma.appointment.create({ data: { patientId, clinicId, requestedById: director.id, scheduledAt: createdAt, durationMinutes: 30, reason: 'SNIS E2E' } });
      return prisma.consultation.create({ data: { clinicId, patientId, appointmentId: appointment.id, providerId: director.id, createdAt, encounterType } });
    };
    await consult(adult.id, new Date('2026-10-02T09:00:00Z'));
    const c1 = await consult(child.id, at);
    await consult(adult.id, at, 'EMERGENCY');
    await prisma.diagnosis.create({ data: { patientId: child.id, consultationId: c1.id, code: 'B50.9', codeSystem: 'ICD10', description: 'Paludisme à falciparum', recordedAt: at } });
    await prisma.diagnosis.create({ data: { patientId: adult.id, description: 'Lombalgie', recordedAt: at } });

    const report = await snis.report('2026-11', { userId: director.id });
    const value = (code: string) => report.values.find((row) => row.code === code)?.value;
    assert.equal(report.period, '202611');
    assert.equal(value('CONS_TOTAL'), 2);
    assert.equal(value('CONS_0-11M_F'), 1);
    assert.equal(value('CONS_25-49A_M'), 1);
    assert.equal(value('CONS_NOUV'), 1);
    assert.equal(value('CONS_URG'), 1);
    assert.equal(value('PALU'), 1);
    assert.equal(report.quality.diagnosesWithoutIcd, 1);

    await assert.rejects(() => snis.exportCsv('2026-11', 'dhis2', { userId: director.id }), BadRequestException);
    await snis.saveSettings({ orgUnit: 'OU123', mapping: { CONS_TOTAL: { dataElement: 'deCons', categoryOptionCombo: 'coc' }, 'bad code': { dataElement: 'x' } } }, { userId: director.id });
    const dhis2 = await snis.exportCsv('2026-11', 'dhis2', { userId: director.id });
    assert.equal(dhis2.csv.split('\n')[1], 'deCons,202611,OU123,coc,,2');
    assert.ok(dhis2.unmapped.includes('PALU'));
  } finally {
    await prisma.$disconnect();
  }
});
