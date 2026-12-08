import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { PrismaClient, RoleSlug } from '@prisma/client';
import { ClinicContextService } from '../../src/core/clinic-context.service';
import { WorkflowMetricsService } from '../../src/workflow-metrics/workflow-metrics.service';

const databaseUrl = process.env.TEST_DATABASE_URL;

test('PostgreSQL : le journal de mesure enregistre les workflows et seule la direction lit les médianes', { skip: !databaseUrl }, async () => {
  if (!databaseUrl) return;
  const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  const metrics = new WorkflowMetricsService(prisma as never, new ClinicContextService(prisma as never));
  const suffix = randomUUID().slice(0, 10);
  let clinicId: string | undefined;
  const user = (role: RoleSlug, name: string) => prisma.user.create({
    data: { clinicId: clinicId as string, primaryRole: role, email: `${name}-${suffix}@e2e.local`, username: `${name}-${suffix}`, displayName: name, firstName: name, lastName: 'E2E', passwordHash: 'x' },
  });
  try {
    const clinic = await prisma.clinic.create({ data: { name: `Mesure ${suffix}`, timezone: 'Africa/Lubumbashi' } });
    clinicId = clinic.id;
    const admin = await user(RoleSlug.ADMIN, 'admin');
    const nurse = await user(RoleSlug.NURSE, 'infirmier');
    const startedAt = new Date(Date.now() - 120_000).toISOString();
    for (const durationMs of [60_000, 90_000, 120_000]) {
      await metrics.record({ workflow: 'NURSING_ACT', outcome: 'SAVED', durationMs, clicks: 8, fieldsTyped: 5, startedAt }, { userId: nurse.id });
    }
    await metrics.record({ workflow: 'NURSING_ACT', outcome: 'CANCELLED', durationMs: 4_000, clicks: 1, fieldsTyped: 0, startedAt }, { userId: nurse.id });
    await assert.rejects(() => metrics.record({ workflow: 'UNKNOWN', outcome: 'SAVED', durationMs: 1, clicks: 0, fieldsTyped: 0, startedAt }, { userId: nurse.id }), BadRequestException);
    await assert.rejects(() => metrics.summary(4, { userId: nurse.id }), ForbiddenException);
    const summary = await metrics.summary(4, { userId: admin.id });
    const row = summary.rows.find((item) => item.workflow === 'NURSING_ACT');
    assert.equal(row?.count, 3);
    assert.equal(row?.abandoned, 1);
    assert.equal(row?.medianSeconds, 90);
  } finally {
    if (clinicId) {
      await prisma.workflowMeasure.deleteMany({ where: { clinicId } }).catch(() => undefined);
      await prisma.user.deleteMany({ where: { clinicId } }).catch(() => undefined);
      await prisma.clinic.delete({ where: { id: clinicId } }).catch(() => undefined);
    }
    await prisma.$disconnect();
  }
});
