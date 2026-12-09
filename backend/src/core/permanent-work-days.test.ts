import assert from 'node:assert/strict';
import test from 'node:test';
import { parseWorkDays, permanentWorkDays, weekdayOfSerial } from './permanent-work-days';

test('jours travaillés : ceux de l’employé, sinon ceux de l’établissement', () => {
  assert.deepEqual(permanentWorkDays(null, '1,2,3,4,5'), [1, 2, 3, 4, 5]);
  assert.deepEqual(permanentWorkDays('2,4,6', '1,2,3,4,5'), [2, 4, 6]);
  assert.deepEqual(permanentWorkDays(null, null), [1, 2, 3, 4, 5, 6]);
  assert.equal(parseWorkDays('9,0,x'), null);
  assert.deepEqual(parseWorkDays([3, 1, 3]), [1, 3]);
});

test('jour de la semaine d’un jour de l’établissement', () => {
  // 2026-12-07 is a Monday.
  const serial = Math.floor(Date.UTC(2026, 11, 7) / 86_400_000);
  assert.equal(weekdayOfSerial(serial), 1);
  assert.equal(weekdayOfSerial(serial + 6), 7);
});
