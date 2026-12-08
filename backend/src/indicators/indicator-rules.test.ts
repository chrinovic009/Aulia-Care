import assert from 'node:assert/strict';
import test from 'node:test';
import { averageLengthOfStay, mortalityRate, occupancyRate, patientDaysInWindow, turnover } from './indicator-rules';

const d = (iso: string) => new Date(iso);

test('indicateurs : journées, occupation, DMS, mortalité, rotation', () => {
  const from = d('2026-11-01T00:00:00Z'); const to = d('2026-12-01T00:00:00Z');
  assert.equal(patientDaysInWindow(d('2026-10-30T00:00:00Z'), d('2026-11-03T00:00:00Z'), from, to), 2);
  assert.equal(patientDaysInWindow(d('2026-11-25T00:00:00Z'), null, from, to), 6);
  assert.equal(patientDaysInWindow(d('2026-12-02T00:00:00Z'), null, from, to), 0);
  assert.equal(occupancyRate(150, 10, from, to), 50);
  assert.equal(occupancyRate(10, 0, from, to), null);
  assert.equal(averageLengthOfStay([{ admittedAt: d('2026-11-01T00:00:00Z'), dischargedAt: d('2026-11-04T00:00:00Z') }, { admittedAt: d('2026-11-10T00:00:00Z'), dischargedAt: d('2026-11-15T00:00:00Z') }]), 4);
  assert.equal(mortalityRate(2, 38), 5);
  assert.equal(mortalityRate(0, 0), null);
  assert.equal(turnover(40, 10), 4);
});
