import assert from 'node:assert/strict';
import test from 'node:test';
import { coverageGaps, overlaps, validateLineRoles, validateShiftPeriod } from './on-call-rules';

const at = (h: number) => new Date(Date.UTC(2026, 11, 10, h));

test('Garde : durée de 1 à 48 h, pas déjà terminée', () => {
  const now = at(0);
  assert.throws(() => validateShiftPeriod(at(8), at(8), now), /suivre/);
  assert.throws(() => validateShiftPeriod(at(8), new Date(at(8).getTime() + 30 * 60_000), now), /une heure/);
  assert.throws(() => validateShiftPeriod(at(0), new Date(at(0).getTime() + 49 * 3_600_000), now), /48/);
  assert.throws(() => validateShiftPeriod(new Date(at(0).getTime() - 86_400_000), new Date(at(0).getTime() - 3_600_000), now), /terminée/);
  validateShiftPeriod(at(8), at(20), now);
});

test('Garde : chevauchement et trous de couverture', () => {
  assert.equal(overlaps({ start: at(8), end: at(20) }, { start: at(19), end: at(23) }), true);
  assert.equal(overlaps({ start: at(8), end: at(20) }, { start: at(20), end: at(23) }), false);
  const gaps = coverageGaps([{ start: at(8), end: at(14) }, { start: at(12), end: at(18) }, { start: at(20), end: at(23) }], at(6), at(24));
  assert.deepEqual(gaps.map((gap) => [gap.start.getUTCHours(), gap.end.getUTCHours()]), [[6, 8], [18, 20], [23, 0]]);
  assert.equal(coverageGaps([{ start: at(0), end: at(24) }], at(6), at(23)).length, 0);
});

test('Ligne de garde : professions autorisées uniquement', () => {
  assert.deepEqual(validateLineRoles(['PHYSICIAN', 'PHYSICIAN', 'SURGEON']), ['PHYSICIAN', 'SURGEON']);
  assert.throws(() => validateLineRoles(['NURSE']), /Professions/);
  assert.throws(() => validateLineRoles([]), /Professions/);
});
