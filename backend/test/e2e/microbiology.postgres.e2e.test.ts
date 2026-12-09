import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { PrismaClient, RoleSlug } from '@prisma/client';
import { ClinicContextService } from '../../src/core/clinic-context.service';
import { MicrobiologyService } from '../../src/microbiology/microbiology.service';

const databaseUrl = process.env.TEST_DATABASE_URL;

test('PostgreSQL : ECBU positif à E. coli BLSE, validation par un autre biologiste, résultat et alerte BMR', { skip: !databaseUrl }, async () => {
  if (!databaseUrl) return;
  const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  const micro = new MicrobiologyService(prisma as never, new ClinicContextService(prisma as never));
  const suffix = randomUUID().slice(0, 10);
  try {
    const clinic = await prisma.clinic.create({ data: { name: `Micro ${suffix}`, timezone: 'Africa/Lubumbashi' } });
    const clinicId = clinic.id;
    const user = (role: RoleSlug, name: string) => prisma.user.create({ data: { clinicId, primaryRole: role, email: `${name}-${suffix}@e2e.local`, username: `${name}-${suffix}`, displayName: name, firstName: name, lastName: 'E2E', passwordHash: 'x' } });
    const tech = await user(RoleSlug.LAB_TECHNICIAN, 'tech'); const manager = await user(RoleSlug.LAB_MANAGER, 'bio'); const manager2 = await user(RoleSlug.LAB_MANAGER, 'bio2'); const doctor = await user(RoleSlug.PHYSICIAN, 'med');
    const patient = await prisma.patient.create({ data: { clinicId, firstName: 'Ngoy', lastName: suffix, gender: 'F', dateOfBirth: new Date('1990-01-01') } });
    const section = await prisma.labSection.create({ data: { clinicId, name: 'Microbiologie' } });
    const category = await prisma.labCategory.create({ data: { clinicId, sectionId: section.id, name: 'Bactériologie' } });
    const ecbu = await prisma.labTest.create({ data: { clinicId, categoryId: category.id, code: `ECBU-${suffix}`, name: 'ECBU avec antibiogramme', price: 20 } });
    const request = await prisma.labRequest.create({ data: { clinicId, patientId: patient.id, requestedById: doctor.id } });
    const item = await prisma.labRequestItem.create({ data: { labRequestId: request.id, labTestId: ecbu.id, status: 'RECEIVED', specimenLabel: `U-${suffix}` } });

    assert.equal((await micro.bench({ userId: tech.id })).waiting.some((row) => row.id === item.id), true);
    const culture = await micro.start({ labRequestItemId: item.id, specimenType: 'URINES', directExam: 'Leucocytes 10^5/mL', gramStain: 'Bacilles Gram négatif' }, { userId: tech.id });
    await assert.rejects(() => micro.start({ labRequestItemId: item.id, specimenType: 'URINES' }, { userId: tech.id }), ConflictException);
    await assert.rejects(() => micro.validate(culture.id, 'x', { userId: manager.id }), BadRequestException);
    const isolate = await micro.addIsolate(culture.id, { organism: 'Escherichia coli', cfuPerMl: 1e5, susceptibility: [{ antibiotic: 'Ceftriaxone', sir: 'R', value: 10 }, { antibiotic: 'Imipénème', sir: 'S', value: 30 }, { antibiotic: 'Nitrofurantoïne', sir: 'S' }] }, { userId: tech.id });
    assert.deepEqual(isolate.flags, ['BLSE_SUSPECTEE']);
    assert.equal(isolate.significant, true);
    await assert.rejects(() => micro.validate(culture.id, 'Infection urinaire', { userId: tech.id }), ForbiddenException);
    const validated = await micro.validate(culture.id, 'Infection urinaire à E. coli BLSE suspectée.', { userId: manager2.id });
    assert.deepEqual(validated.flags, ['BLSE_SUSPECTEE']);
    const result = await prisma.labResult.findFirst({ where: { labRequestItemId: item.id } });
    assert.equal(result?.resultStatus, 'BIOLOGICALLY_VALIDATED');
    assert.match(result?.textValue ?? '', /Ceftriaxone R/);
    assert.equal((await prisma.labRequestItem.findUnique({ where: { id: item.id } }))?.status, 'AVAILABLE');
    assert.equal(await prisma.qualityRecord.count({ where: { clinicId, refId: culture.id, alert: true } }), 1);
    const stats = await micro.statistics(365, { userId: doctor.id });
    assert.equal(stats.rates.find((row) => row.antibiotic === 'Ceftriaxone')?.rate, 100);
    assert.equal(stats.flags.BLSE_SUSPECTEE, 1);
    void manager;
  } finally {
    await prisma.$disconnect();
  }
});
