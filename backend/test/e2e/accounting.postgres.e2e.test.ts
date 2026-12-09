import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { BadRequestException } from '@nestjs/common';
import { PrismaClient, RoleSlug } from '@prisma/client';
import { ClinicContextService } from '../../src/core/clinic-context.service';
import { AccountingService } from '../../src/accounting/accounting.service';

const databaseUrl = process.env.TEST_DATABASE_URL;

test('PostgreSQL : SYSCOHADA — écritures générées une seule fois, grand livre et balance équilibrée', { skip: !databaseUrl }, async () => {
  if (!databaseUrl) return;
  const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  const accounting = new AccountingService(prisma as never, new ClinicContextService(prisma as never));
  const suffix = randomUUID().slice(0, 10);
  let clinicId: string | undefined;
  try {
    const clinic = await prisma.clinic.create({ data: { name: `Compta ${suffix}`, timezone: 'Africa/Lubumbashi' } });
    clinicId = clinic.id;
    const finance = await prisma.user.create({ data: { clinicId, primaryRole: RoleSlug.FINANCE, email: `fin-${suffix}@e2e.local`, username: `fin-${suffix}`, displayName: 'fin', firstName: 'Fin', lastName: 'E2E', passwordHash: 'x' } });
    const patient = await prisma.patient.create({ data: { clinicId, firstName: 'Mwamba', lastName: suffix, gender: 'F', dateOfBirth: new Date('1990-01-01') } });
    const day = new Date('2026-11-10T10:00:00Z');
    await prisma.invoice.create({ data: { clinicId, patientId: patient.id, type: 'LABORATORY', totalAmount: 50000, balanceDue: 0, issuedAt: day } });
    await prisma.patientDeposit.create({ data: { clinicId, patientId: patient.id, amountCdf: 100000, paidAmount: 100000, method: 'CASH', receivedById: finance.id, receivedAt: day } });
    const range = { from: '2026-11-01T00:00:00Z', to: '2026-12-01T00:00:00Z' };

    const first = await accounting.generate(range, { userId: finance.id });
    assert.equal(first.total, 2);
    assert.equal((await accounting.generate(range, { userId: finance.id })).total, 0);

    const drafts = await accounting.balance({ ...range, drafts: 'true' }, { userId: finance.id });
    assert.equal(drafts.totals.debit, drafts.totals.credit);
    assert.equal(drafts.income.products, 50000);
    assert.equal(drafts.treasury.cash, 100000);
    assert.equal(drafts.receivables.depositsHeld, 100000);
    assert.equal((await accounting.balance(range, { userId: finance.id })).accounts.length, 0);

    const ledger = await accounting.ledger({ ...range, account: '411', drafts: 'true' }, { userId: finance.id });
    assert.equal(ledger.closing, 50000);
    await assert.rejects(() => accounting.ledger({ ...range, account: 'caisse' }, { userId: finance.id }), BadRequestException);
  } finally {
    if (clinicId) {
      await prisma.accountingJournalLine.deleteMany({ where: { entry: { clinicId } } }).catch(() => undefined);
      await prisma.accountingJournalEntry.deleteMany({ where: { clinicId } }).catch(() => undefined);
    }
    await prisma.$disconnect();
  }
});
