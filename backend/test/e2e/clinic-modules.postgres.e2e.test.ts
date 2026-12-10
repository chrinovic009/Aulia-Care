import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { PrismaClient, RoleSlug } from '@prisma/client';
import { CareModulesService } from '../../src/platform/modules/care-modules.service';
import { SIZE_PRESETS } from '../../src/platform/modules/care-modules.catalog';

const databaseUrl = process.env.TEST_DATABASE_URL;

test('PostgreSQL : modules ajustés à la taille de l’établissement par le DEV, API et unités refusées hors modules', { skip: !databaseUrl }, async () => {
  if (!databaseUrl) return;
  const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  const modules = new CareModulesService(prisma as never);
  const suffix = randomUUID().slice(0, 10);
  try {
    const clinic = await prisma.clinic.create({ data: { name: `Modules ${suffix}`, timezone: 'Africa/Lubumbashi' } });
    const dev = await prisma.user.create({ data: { primaryRole: RoleSlug.DEV, email: `dev-${suffix}@e2e.local`, username: `dev-${suffix}`, displayName: 'dev', firstName: 'Dev', lastName: 'E2E', passwordHash: 'x' } });

    // No configuration yet: everything stays available (existing installations are not cut off).
    assert.equal((await modules.snapshot(clinic.id, true)).configured, false);
    await modules.assertRequestAllowed(clinic.id, '/api/morgue', 'GET');

    await assert.rejects(() => modules.configure(clinic.id, { modules: ['MORGUE'] }, { userId: dev.id, role: 'ADMIN' }), ForbiddenException);
    await assert.rejects(() => modules.configure(clinic.id, { modules: ['BANQUE_SANG'] }, { userId: dev.id, role: 'DEV' }), BadRequestException);
    await prisma.careUnit.create({ data: { clinicId: clinic.id, kind: 'DIALYSIS', code: `DIA-${suffix}`.slice(0, 20), name: 'Dialyse' } });
    const saved = await modules.configure(clinic.id, { preset: 'PETITE_CLINIQUE', modules: SIZE_PRESETS.PETITE_CLINIQUE.modules }, { userId: dev.id, role: 'DEV' });
    assert.equal(saved.preset, 'PETITE_CLINIQUE');
    assert.equal(saved.warnings.length, 1);

    await assert.rejects(() => modules.assertRequestAllowed(clinic.id, '/api/morgue', 'GET'), /Morgue/);
    await assert.rejects(() => modules.assertRequestAllowed(clinic.id, '/api/imaging/requests', 'POST'), /Imagerie/);
    await modules.assertRequestAllowed(clinic.id, '/api/imaging/requests', 'GET');
    await modules.assertRequestAllowed(clinic.id, '/api/hospitalizations', 'POST');
    await modules.assertRequestAllowed(clinic.id, '/api/patients', 'POST');
    await assert.rejects(() => modules.assertUnitKindAllowed(clinic.id, 'DIALYSIS'), ForbiddenException);
    await modules.assertUnitKindAllowed(clinic.id, 'EMERGENCY');

    const view = await modules.forClinic(clinic.id, 'DEV');
    assert.equal(view.unitsByKind.DIALYSIS, 1);
    assert.ok(await prisma.auditTrail.findFirst({ where: { entity: 'ClinicModuleConfiguration', entityId: (await prisma.clinicModuleConfiguration.findUnique({ where: { clinicId: clinic.id } }))!.id } }));
  } finally {
    await prisma.$disconnect();
  }
});
