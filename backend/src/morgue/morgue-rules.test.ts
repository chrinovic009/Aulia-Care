import assert from 'node:assert/strict';
import test from 'node:test';
import { morgueDays, morgueFee } from './morgue-rules';

test('morgue : jours commencés et frais après les jours gratuits', () => {
  const received = new Date('2026-12-01T10:00:00Z');
  assert.equal(morgueDays(received, new Date('2026-12-01T18:00:00Z')), 1);
  assert.equal(morgueDays(received, new Date('2026-12-04T11:00:00Z')), 4);
  assert.equal(morgueFee(4, 10000, 1), 30000);
  assert.equal(morgueFee(1, 10000, 2), 0);
});
