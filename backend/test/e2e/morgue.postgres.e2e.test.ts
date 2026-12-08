import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { PrismaClient, RoleSlug } from '@prisma/client';
import { ClinicContextService } from '../../src/core/clinic-context.service';
import { MorgueService } from '../../src/morgue/morgue.service';

const databaseUrl = process.env.TEST_DATABASE_URL;

test('PostgreSQL : morgue — réception après déclaration, remise seulement après certificat, frais facturés', { skip: !databaseUrl }, async () => {
  if (!databaseUrl) return;
  const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  const morgue = new MorgueService(prisma as never, new ClinicContextService(prisma as never));
  const suffix = randomUUID().slice(0, 10);
  let clinicId: string | undefined;
  try {
    const clinic = await prisma.clinic.create({ data: { name: `Morgue ${suffix}`, timezone: 'Africa/Lubumbashi' } });
    clinicId = clinic.id;
    const user = (role: RoleSlug, name: string) => prisma.user.create({ data: { clinicId: clinic.id, primaryRole: role, email: `${name}-${suffix}@e2e.local`, username: `${name}-${suffix}`, displayName: name, firstName: name, lastName: 'E2E', passwordHash: 'x' } });
    const admin = await user(RoleSlug.ADMIN, 'admin');
    const nurse = await user(RoleSlug.NURSE, 'infirmier');
    const patient = await prisma.patient.create({ data: { clinicId: clinic.id, firstName: 'Ilunga', lastName: suffix, gender: 'M', dateOfBirth: new Date('1950-01-01') } });

    await assert.rejects(() => morgue.receive({ patientId: patient.id }, { userId: nurse.id }), BadRequestException);
    const record = await prisma.patientDeathRecord.create({ data: { clinicId: clinic.id, patientId: patient.id, occurredAt: new Date(Date.now() - 3 * 86_400_000), status: 'REPORTED' } });
    await morgue.setPolicy({ dailyRate: 10000, freeDays: 1 }, { userId: admin.id });
    const stay = await morgue.receive({ patientId: patient.id, compartment: 'C3', belongings: 'Montre, alliance' }, { userId: nurse.id });
    await assert.rejects(() => morgue.receive({ patientId: patient.id }, { userId: nurse.id }), ConflictException);
    await prisma.morgueStay.update({ where: { id: stay.id }, data: { receivedAt: new Date(Date.now() - 3 * 86_400_000 + 3_600_000) } });
    await assert.rejects(() => morgue.release(stay.id, { releasedToName: 'Mbuyi Ilunga', releasedToRelation: 'Fils' }, { userId: nurse.id }), BadRequestException);
    await prisma.patientDeathRecord.update({ where: { id: record.id }, data: { status: 'CERTIFIED', certifiedAt: new Date(), causeOfDeath: 'Arrêt cardio-respiratoire' } });
    await assert.rejects(() => morgue.release(stay.id, { releasedToName: 'Mbuyi Ilunga' }, { userId: nurse.id }), BadRequestException);
    const released = await morgue.release(stay.id, { releasedToName: 'Mbuyi Ilunga', releasedToRelation: 'Fils', releasedToDocument: 'Carte d’électeur' }, { userId: nurse.id });
    assert.equal(released.days, 3);
    assert.equal(released.fee, 20000);
    const invoice = await prisma.invoice.findUnique({ where: { id: released.invoiceId! } });
    assert.equal(Number(invoice?.totalAmount), 20000);
    assert.equal((await morgue.overview({ userId: nurse.id })).released.length, 1);
  } finally {
    if (clinicId) {
      await prisma.morgueStay.deleteMany({ where: { clinicId } }).catch(() => undefined);
      await prisma.morguePolicy.deleteMany({ where: { clinicId } }).catch(() => undefined);
    }
    await prisma.$disconnect();
  }
});
