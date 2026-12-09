import assert from 'node:assert/strict';
import test from 'node:test';
import { DAY_MS, expectedDelivery, gestationalWeeks, isFemale, planVisits, recommendations } from './antenatal-calendar';

const lmpAt = (weeks: number, now: Date) => new Date(now.getTime() - weeks * 7 * DAY_MS);
const now = new Date('2026-12-04T09:00:00Z');

test('CPN recentrée : une femme vue tôt a ses quatre contacts', () => {
  const lmp = lmpAt(10, now);
  assert.equal(gestationalWeeks(lmp, now), 10);
  const visits = planVisits(lmp, now);
  assert.equal(visits.length, 4);
  assert.deepEqual(visits.map((visit) => visit.slot?.key), ['T1', 'T2', 'T3', 'T4']);
  assert.equal(gestationalWeeks(lmp, visits[1].windowStart), 24);
  assert.equal(gestationalWeeks(lmp, visits[1].windowEnd), 28);
  assert.equal(gestationalWeeks(lmp, visits[2].windowStart), 30);
  assert.equal(gestationalWeeks(lmp, visits[3].windowStart), 36);
  assert.equal(expectedDelivery(lmp).getTime() - lmp.getTime(), 280 * DAY_MS);
});

test('CPN recentrée : une femme vue tard commence le jour même, puis les contacts encore à venir', () => {
  const twenty = planVisits(lmpAt(20, now), now);
  assert.deepEqual(twenty.map((visit) => visit.slot?.key ?? 'EXTRA'), ['EXTRA', 'T2', 'T3', 'T4']);
  const twentySix = planVisits(lmpAt(26, now), now);
  assert.deepEqual(twentySix.map((visit) => visit.slot?.key), ['T2', 'T3', 'T4']);
  assert.equal(planVisits(lmpAt(38, now), now).length, 1);
});

test('CPN : les soins proposés suivent l’âge de la grossesse et ce qui a déjà été donné', () => {
  const first = recommendations(10, 1, [], now);
  assert.ok(first.some((item) => item.startsWith('Examens')));
  assert.ok(first.some((item) => item.includes('Td : première dose')));
  assert.ok(!first.some((item) => item.startsWith('TPI')), 'pas de TPI avant 13 semaines');
  const recent = [{ completedAt: new Date(now.getTime() - 10 * DAY_MS), care: ['td', 'sp', 'deworming'] }];
  const second = recommendations(26, 2, recent, now);
  assert.ok(!second.some((item) => item.startsWith('TPI')), 'au moins un mois entre deux doses de SP');
  assert.ok(!second.some((item) => item.startsWith('Vaccin Td')), 'Td 2 quatre semaines après Td 1');
  const later = recommendations(32, 3, [{ completedAt: new Date(now.getTime() - 40 * DAY_MS), care: ['td', 'sp'] }], now);
  assert.ok(later.some((item) => item.startsWith('TPI : dose 2')));
  assert.ok(later.some((item) => item.includes('deuxième dose')));
  assert.ok(recommendations(36, 4, [], now).some((item) => item.startsWith('Plan d’accouchement')));
});

test('la CPN concerne uniquement les femmes', () => {
  for (const value of ['F', 'Femme', 'féminin', 'female']) assert.equal(isFemale(value), true, value);
  for (const value of ['M', 'Homme', 'O', '', null]) assert.equal(isFemale(value), false, String(value));
});
