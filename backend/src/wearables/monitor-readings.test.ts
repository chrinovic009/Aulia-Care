import assert from 'node:assert/strict';
import test from 'node:test';
import { cleanReadings, readingSummary } from './monitor-readings';

test('moniteur : valeurs plausibles gardées, artefacts et lectures vides écartés', () => {
  const now = new Date('2026-12-08T12:00:00Z');
  const readings = cleanReadings([
    { at: '2026-12-08T11:59:00Z', hr: 72, sbp: 118, spo2: 140, etco2: 35 },
    { at: '2026-12-08T11:58:00Z', spo2: 'n/a' },
    { at: '2026-12-09T11:00:00Z', hr: 80 },
    { at: 'bad', hr: 80 },
  ], now);
  assert.equal(readings.length, 1);
  assert.deepEqual(readings[0].values, { hr: 72, sbp: 118, etco2: 35 });
  assert.equal(readingSummary(readings[0].values), 'FC 72 · PAS 118 · EtCO₂ 35');
  assert.deepEqual(cleanReadings('x', now), []);
});
