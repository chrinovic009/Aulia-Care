import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { PrismaClient, RoleSlug } from '@prisma/client';
import { CashService } from '../../src/cash/cash.service';
import { ClinicContextService } from '../../src/core/clinic-context.service';

const databaseUrl = process.env.TEST_DATABASE_URL;

test('PostgreSQL : caisse ouverte, caution en dollars au taux du jour, clôture avec écart expliqué, remise à la finance', { skip: !databaseUrl }, async () => {
  if (!databaseUrl) return;
  const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  const cash = new CashService(prisma as never, new ClinicContextService(prisma as never), {} as never);
  const suffix = randomUUID().slice(0, 10);
  let clinicId: string | undefined;
  try {
    const clinic = await prisma.clinic.create({ data: { name: `Caisse ${suffix}`, timezone: 'Africa/Lubumbashi' } });
    clinicId = clinic.id;
    const user = (role: RoleSlug, name: string) => prisma.user.create({ data: { clinicId: clinic.id, primaryRole: role, email: `${name}-${suffix}@e2e.local`, username: `${name}-${suffix}`, displayName: name, firstName: name, lastName: 'E2E', passwordHash: 'x' } });
    const cashier = await user(RoleSlug.CASHIER, 'caissier');
    const finance = await user(RoleSlug.FINANCE, 'finance');
    const patient = await prisma.patient.create({ data: { clinicId: clinic.id, firstName: 'Mbuyi', lastName: suffix, gender: 'M', dateOfBirth: new Date('1980-01-01') } });

    await assert.rejects(() => cash.setRate(2850, { userId: cashier.id }), ForbiddenException);
    await assert.rejects(() => cash.receiveDeposit({ patientId: patient.id, currency: 'USD', paidAmount: 50, method: 'CASH' }, { userId: cashier.id }), BadRequestException);
    assert.equal((await cash.setRate(2850, { userId: finance.id }))?.usdToCdf, 2850);
    await assert.rejects(() => cash.receiveDeposit({ patientId: patient.id, currency: 'USD', paidAmount: 50, method: 'CASH' }, { userId: cashier.id }), ConflictException);

    const session = await cash.open({ openingCdf: 100000, openingUsd: 20 }, { userId: cashier.id });
    await assert.rejects(() => cash.open({}, { userId: cashier.id }), ConflictException);
    const deposit = await cash.receiveDeposit({ patientId: patient.id, currency: 'USD', paidAmount: 50, method: 'CASH' }, { userId: cashier.id });
    assert.equal(Number(deposit.amountCdf), 142500);
    const mine = await cash.mySession({ userId: cashier.id });
    assert.deepEqual(mine.session?.expected, { CDF: 100000, USD: 70 });

    await cash.refundDeposit(deposit.id, { userId: cashier.id });
    assert.deepEqual((await cash.mySession({ userId: cashier.id })).session?.expected, { CDF: 100000, USD: 20 });

    await assert.rejects(() => cash.close(session.id, { countedCdf: 99000, countedUsd: 20 }, { userId: cashier.id }), BadRequestException);
    const closed = await cash.close(session.id, { countedCdf: 99000, countedUsd: 20, note: 'Erreur de rendu de monnaie' }, { userId: cashier.id });
    assert.deepEqual(closed.variance, { CDF: -1000, USD: 0 });
    await assert.rejects(() => cash.handOver(session.id, { userId: cashier.id }), ForbiddenException);
    assert.equal((await cash.handOver(session.id, { userId: finance.id })).status, 'HANDED_OVER');
    assert.equal((await cash.sessions(7, { userId: finance.id })).length, 1);
  } finally {
    if (clinicId) {
      await prisma.patientDeposit.deleteMany({ where: { clinicId } }).catch(() => undefined);
      await prisma.cashSession.deleteMany({ where: { clinicId } }).catch(() => undefined);
      await prisma.exchangeRate.deleteMany({ where: { clinicId } }).catch(() => undefined);
    }
    await prisma.$disconnect();
  }
});
