import assert from 'node:assert/strict';
import test from 'node:test';
import { invoiceMention, normalizationHash, validateNormalization, validateSettings } from './fiscal-rules';

const issued = new Date('2026-12-09T08:00:00Z');
const now = new Date('2026-12-09T09:00:00Z');
const ok = { buyerType: 'PARTICULIER', defCode: 'ABCD-1234-EFGH', defCounters: '125/130 FV', defDateTime: '2026-12-09T08:30:00Z' };

test('Paramètres fiscaux : NIF et DEF obligatoires pour activer', () => {
  assert.throws(() => validateSettings({ enabled: true, nif: 'A1234567' }), /DEF/);
  assert.deepEqual(validateSettings({ enabled: true, nif: 'A1234567', defNim: 'DEF-0001' }), { enabled: true, nif: 'A1234567', defNim: 'DEF-0001' });
  assert.equal(validateSettings({}).enabled, false);
});

test('Normalisation : éléments du dispositif et acheteur', () => {
  assert.equal(validateNormalization(ok, issued, now).defCode, 'ABCD-1234-EFGH');
  assert.throws(() => validateNormalization({ ...ok, buyerType: 'ENTREPRISE' }, issued, now), /NIF/);
  assert.throws(() => validateNormalization({ ...ok, defCode: 'abc' }, issued, now), /Code DEF/);
  assert.throws(() => validateNormalization({ ...ok, defCounters: '' }, issued, now), /Compteurs/);
  assert.throws(() => validateNormalization({ ...ok, defDateTime: '2026-12-10T08:00:00Z' }, issued, now), /futur/);
  assert.throws(() => validateNormalization({ ...ok, defDateTime: '2026-12-01T08:00:00Z' }, issued, now), /précéder/);
});

test('Normalisation : mention légale et empreinte', () => {
  assert.equal(invoiceMention(false, false), null);
  assert.match(String(invoiceMention(true, false)), /non normalisée/);
  assert.equal(invoiceMention(true, true), 'Facture normalisée');
  const base = { invoiceId: 'i', totalAmount: '100.00', defCode: 'c', defCounters: 'k', defNim: 'n', defDateTime: 'd', buyerNif: null };
  assert.notEqual(normalizationHash(base), normalizationHash({ ...base, totalAmount: '101.00' }));
});
