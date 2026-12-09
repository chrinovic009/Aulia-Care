import assert from 'node:assert/strict';
import test from 'node:test';
import { computeNews2, isVitalSet, news2Applicability, news2InputFromAct, scoreHeartRate, scoreRespiratoryRate, scoreSpo2, scoreSystolic, scoreTemperature } from './news2';

const normal = { respiratoryRate: 16, spo2: 98, onOxygen: false, systolic: 125, heartRate: 75, consciousness: 'A', temperature: 37 };

test('NEWS2 : barèmes de chaque paramètre (RCP 2017)', () => {
  assert.deepEqual([8, 9, 11, 12, 20, 21, 24, 25].map(scoreRespiratoryRate), [3, 1, 1, 0, 0, 2, 2, 3]);
  assert.deepEqual([91, 92, 93, 94, 95, 96].map((s) => scoreSpo2(s, false, false)), [3, 2, 2, 1, 1, 0]);
  assert.deepEqual([90, 91, 100, 101, 110, 111, 219, 220].map(scoreSystolic), [3, 2, 2, 1, 1, 0, 0, 3]);
  assert.deepEqual([40, 41, 50, 51, 90, 91, 110, 111, 130, 131].map(scoreHeartRate), [3, 1, 1, 0, 0, 1, 1, 2, 2, 3]);
  assert.deepEqual([35.0, 35.1, 36.0, 36.1, 38.0, 38.1, 39.0, 39.1].map(scoreTemperature), [3, 1, 1, 0, 0, 1, 1, 2]);
});

test('NEWS2 : échelle SpO2 2 ne pénalise les saturations hautes que sous oxygène', () => {
  assert.deepEqual([83, 84, 85, 86, 87, 88, 92].map((s) => scoreSpo2(s, true, true)), [3, 2, 2, 1, 1, 0, 0]);
  assert.deepEqual([93, 94, 95, 96, 97].map((s) => scoreSpo2(s, true, true)), [1, 1, 2, 2, 3]);
  assert.equal(scoreSpo2(97, false, true), 0);
});

test('NEWS2 : patient stable = 0, surveillance 12 h, pas d’escalade', () => {
  const result = computeNews2(normal);
  assert.equal(result.score, 0);
  assert.equal(result.risk, 'FAIBLE');
  assert.equal(result.escalate, false);
  assert.equal(result.monitoringMinutes, 720);
});

test('NEWS2 : un paramètre à 3 seul déclenche l’alerte rouge', () => {
  const result = computeNews2({ ...normal, consciousness: 'C' });
  assert.equal(result.score, 3);
  assert.equal(result.risk, 'FAIBLE_ALERTE_ROUGE');
  assert.equal(result.escalate, true);
  assert.equal(result.onCall, false);
  assert.equal(result.monitoringMinutes, 60);
});

test('NEWS2 : 5-6 = risque moyen, ≥ 7 = risque élevé avec appel de la garde', () => {
  const medium = computeNews2({ ...normal, respiratoryRate: 22, heartRate: 115, temperature: 38.5 });
  assert.equal(medium.score, 5);
  assert.equal(medium.risk, 'MOYEN');
  const high = computeNews2({ ...normal, respiratoryRate: 26, spo2: 90, onOxygen: true, systolic: 95 });
  assert.equal(high.score, 3 + 3 + 2 + 2);
  assert.equal(high.risk, 'ELEVE');
  assert.equal(high.onCall, true);
  assert.equal(high.monitoringMinutes, 15);
});

test('NEWS2 : constantes incomplètes — total inconnu mais les alertes présentes comptent', () => {
  const quiet = computeNews2({ respiratoryRate: 16, spo2: 98 });
  assert.equal(quiet.score, null);
  assert.equal(quiet.risk, 'INCOMPLET');
  assert.equal(quiet.escalate, false);
  assert.ok(quiet.missing.includes('Conscience (ACVPU)'));
  const alarming = computeNews2({ respiratoryRate: 30, systolic: 85 });
  assert.equal(alarming.score, null);
  assert.equal(alarming.partialScore, 6);
  assert.equal(alarming.risk, 'MOYEN');
  assert.equal(alarming.escalate, true);
});

test('NEWS2 : non applicable avant 16 ans et pendant la grossesse', () => {
  const now = new Date('2026-12-09T10:00:00Z');
  assert.equal(news2Applicability({ dateOfBirth: new Date('2015-01-01'), pregnant: false }, now).applicable, false);
  assert.equal(news2Applicability({ dateOfBirth: new Date('1990-01-01'), pregnant: true }, now).applicable, false);
  assert.equal(news2Applicability({ dateOfBirth: new Date('1990-01-01'), pregnant: false }, now).applicable, true);
});

test('NEWS2 : lecture d’un geste infirmier de constantes', () => {
  assert.equal(isVitalSet(['temperature', 'systolic', 'respiratoryRate', 'spo2']), true);
  assert.equal(isVitalSet(['temperature', 'heartRate']), false);
  assert.deepEqual(news2InputFromAct({ respiratoryRate: 18, oxygen: true, consciousness: 'A', spo2: 95 }), { respiratoryRate: 18, spo2: 95, onOxygen: true, systolic: null, heartRate: null, consciousness: 'A', temperature: null });
});
