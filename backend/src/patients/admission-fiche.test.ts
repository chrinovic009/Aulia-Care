import assert from 'node:assert/strict';
import test from 'node:test';
import { ficheDecision, normalizeFichePolicy } from './admission-fiche';

const now = new Date('2026-03-02T09:00:00Z');
const firstVisit = new Date('2025-05-01T09:00:00Z');

test('Sans règle, l’ancien patient paie la fiche comme un nouveau', () => {
  assert.deepEqual(ficheDecision(normalizeFichePolicy('', ''), 10000, firstVisit, now), { amount: 10000, rule: 'STANDARD', note: null });
});

test('Fiche valable 30 jours : rien à payer dans le mois, le prix normal ensuite', () => {
  const policy = normalizeFichePolicy(30, null);
  assert.equal(ficheDecision(policy, 10000, new Date('2026-02-20T09:00:00Z'), now).amount, 0);
  assert.equal(ficheDecision(policy, 10000, new Date('2026-02-20T09:00:00Z'), now).rule, 'STILL_VALID');
  assert.equal(ficheDecision(policy, 10000, firstVisit, now).amount, 10000, 'venu le 1er mai 2025, revient le 2 mars 2026');
});

test('Réduction des anciens patients, et les deux règles ensemble', () => {
  assert.equal(ficheDecision(normalizeFichePolicy(null, 50), 10000, firstVisit, now).amount, 5000);
  const both = normalizeFichePolicy(7, 30);
  assert.equal(ficheDecision(both, 10000, new Date('2026-02-28T09:00:00Z'), now).amount, 0);
  assert.equal(ficheDecision(both, 10000, firstVisit, now).amount, 7000);
  assert.equal(ficheDecision(both, 10000, null, now).amount, 10000, 'nouveau patient : prix normal');
  assert.throws(() => normalizeFichePolicy(0, null), /de 1 à 365/);
  assert.throws(() => normalizeFichePolicy(null, 120), /de 1 à 100/);
});
