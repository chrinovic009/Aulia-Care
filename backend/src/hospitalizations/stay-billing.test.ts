import assert from 'node:assert/strict';
import test from 'node:test';
import { nightsBetween, stayCharge, stayEstimate } from './stay-billing';

const tz = 'Africa/Lubumbashi';
// 10:00 local on Monday 7 December 2026 (08:00 UTC).
const monday = new Date('2026-12-07T08:00:00Z');
const at = (days: number, hourUtc = 8) => new Date(Date.UTC(2026, 11, 7 + days, hourUtc));

test('Une nuit est comptée à chaque minuit local franchi', () => {
  assert.equal(nightsBetween(monday, at(2), tz), 2, 'lundi → mercredi : 2 nuits');
  assert.equal(nightsBetween(monday, at(0, 20), tz), 0, 'même jour');
  // 23:30 local Monday → 00:30 local Tuesday: one night.
  assert.equal(nightsBetween(new Date('2026-12-07T21:30:00Z'), new Date('2026-12-07T22:30:00Z'), tz), 1);
});

test('Sortie le jour même : une nuit facturée ; sortie après 3 nuits : 3 nuits', () => {
  const sameDay = stayCharge({ admittedAt: monday, billedUntil: null, billedNights: 0, until: at(0, 15), kind: 'FINAL', dailyRate: 25000, timeZone: tz });
  assert.deepEqual(sameDay && { nights: sameDay.nights, amount: sameDay.amount }, { nights: 1, amount: 25000 });
  const three = stayCharge({ admittedAt: monday, billedUntil: null, billedNights: 0, until: at(3), kind: 'FINAL', dailyRate: 25000, timeZone: tz });
  assert.equal(three?.amount, 75000);
});

test('Long séjour : une facture chaque 7 nuits, le solde à la sortie, sans compter deux fois une nuit', () => {
  assert.equal(stayCharge({ admittedAt: monday, billedUntil: null, billedNights: 0, until: at(6), kind: 'INTERIM', dailyRate: 10000, timeZone: tz }), null);
  const week = stayCharge({ admittedAt: monday, billedUntil: null, billedNights: 0, until: at(7, 9), kind: 'INTERIM', dailyRate: 10000, timeZone: tz });
  assert.equal(week?.nights, 7);
  const balance = stayCharge({ admittedAt: monday, billedUntil: week!.toAt, billedNights: 7, until: at(10), kind: 'FINAL', dailyRate: 10000, timeZone: tz });
  assert.equal(balance?.nights, 3);
  assert.equal(stayCharge({ admittedAt: monday, billedUntil: week!.toAt, billedNights: 7, until: at(7, 15), kind: 'FINAL', dailyRate: 10000, timeZone: tz }), null, 'sortie le jour de la facture hebdomadaire : rien de plus');
});

test('Une chambre sans prix ne produit pas de facture, mais l’estimation compte les nuits', () => {
  assert.equal(stayCharge({ admittedAt: monday, billedUntil: null, billedNights: 0, until: at(2), kind: 'FINAL', dailyRate: null, timeZone: tz }), null);
  assert.deepEqual(stayEstimate({ admittedAt: monday, billedUntil: null, billedNights: 0, until: at(2), dailyRate: 15000, timeZone: tz }), { nightsSoFar: 2, unbilledNights: 2, unbilledAmount: 30000 });
});
