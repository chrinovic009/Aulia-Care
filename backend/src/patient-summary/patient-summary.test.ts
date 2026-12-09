import assert from 'node:assert/strict';
import test from 'node:test';
import { buildMeasures, nursingPoints } from './patient-summary';

test('synthèse : dernière valeur datée, précédente, tendance et ancienneté', () => {
  const now = new Date('2026-12-08T12:00:00Z');
  const points = [
    ...nursingPoints([{ actCode: 'VITALS', performedAt: new Date('2026-12-08T10:00:00Z'), values: { temperature: 38.6, heartRate: 110 } }]),
    { key: 'temperature', value: '37.0', at: new Date('2026-12-07T10:00:00Z'), source: 'Constantes' },
    { key: 'weight', value: '70', at: new Date('2026-11-01T10:00:00Z'), source: 'Constantes' },
  ];
  const measures = buildMeasures(points, now);
  const temperature = measures.find((item) => item.key === 'temperature')!;
  assert.equal(temperature.latest.value, '38.6');
  assert.equal(temperature.previous?.value, '37.0');
  assert.equal(temperature.trend, 'UP');
  assert.equal(temperature.stale, false);
  assert.equal(measures.find((item) => item.key === 'weight')!.stale, true);
  assert.equal(measures.find((item) => item.key === 'heartRate')!.trend, null);
});
