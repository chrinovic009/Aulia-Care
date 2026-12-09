import assert from 'node:assert/strict';
import test from 'node:test';
import { accountLabel, accountNumber, isValidAccount, treasuryAccount, trialBalance } from './syscohada';

test('SYSCOHADA : numéros, validité, libellés, trésorerie', () => {
  assert.equal(accountNumber('571-CAISSE'), '571');
  assert.equal(accountNumber('CAISSE'), null);
  assert.equal(isValidAccount('4191-AVANCES-RECUES'), true);
  assert.equal(isValidAccount('70621-SOINS-INFIRMIERS'), true);
  assert.equal(isValidAccount('512-BANQUE'), false);
  assert.equal(isValidAccount('999'), false);
  assert.equal(accountLabel('4191'), 'Clients, avances et acomptes reçus (cautions)');
  assert.equal(treasuryAccount('M_PESA'), '5215-MOBILE-MONEY');
  assert.equal(treasuryAccount('BANK_TRANSFER'), '521-BANQUE');
});

test('SYSCOHADA : balance équilibrée', () => {
  const rows = trialBalance([
    { account: '411-CLIENTS', debit: 100, credit: 0 }, { account: '7061-CONSULTATIONS', debit: 0, credit: 100 },
    { account: '571-CAISSE', debit: 60, credit: 0 }, { account: '411-CLIENTS', debit: 0, credit: 60 },
  ]);
  const client = rows.find((row) => row.number === '411')!;
  assert.equal(client.debitBalance, 40);
  assert.equal(rows.reduce((s, r) => s + r.debitBalance, 0), rows.reduce((s, r) => s + r.creditBalance, 0));
});
