import assert from 'node:assert/strict';
import test from 'node:test';
import { arrivalQueues, isUrgentPriority } from './arrival-routing';

test('orientation : urgences, maternité (CPN seulement), général pour le reste', () => {
  assert.deepEqual(arrivalQueues(['EMERGENCY'], true), { urgent: true, general: false });
  assert.deepEqual(arrivalQueues(['MATERNITY'], true), { urgent: false, general: false });
  assert.deepEqual(arrivalQueues(['INTERNAL_MEDICINE'], true), { urgent: false, general: true });
  // No emergency nurse in the establishment: the general nurses see the urgent patients too.
  assert.deepEqual(arrivalQueues(['INTERNAL_MEDICINE'], false), { urgent: true, general: true });
  assert.deepEqual(arrivalQueues([], true), { urgent: true, general: true });
  assert.equal(isUrgentPriority('Urgence'), true);
  assert.equal(isUrgentPriority('Prioritaire'), false);
  assert.equal(isUrgentPriority(null), false);
});
