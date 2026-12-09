import assert from 'node:assert/strict';
import test from 'node:test';
import { median, summarize, weekOf } from './workflow-metrics';

test('médiane et semaine de mesure', () => {
  assert.equal(median([]), null);
  assert.equal(median([5, 1, 3]), 3);
  assert.equal(median([4, 1, 3, 2]), 3);
  assert.equal(weekOf(new Date('2026-12-10T15:00:00Z')), '2026-12-07');
});

test('résumé par workflow et par semaine, abandons comptés à part', () => {
  const at = new Date('2026-12-08T09:00:00Z');
  const rows = [
    { workflow: 'NURSING_ACT', startedAt: at, durationMs: 60_000, clicks: 10, fieldsTyped: 4, outcome: 'SAVED' },
    { workflow: 'NURSING_ACT', startedAt: at, durationMs: 120_000, clicks: 20, fieldsTyped: 6, outcome: 'SAVED' },
    { workflow: 'NURSING_ACT', startedAt: at, durationMs: 5_000, clicks: 1, fieldsTyped: 0, outcome: 'CANCELLED' },
  ];
  const [row] = summarize(rows);
  assert.equal(row.count, 2);
  assert.equal(row.abandoned, 1);
  assert.equal(row.medianSeconds, 90);
  assert.equal(row.medianClicks, 15);
  assert.equal(row.label, 'Geste ou constantes infirmières');
});
