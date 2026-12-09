import assert from 'node:assert/strict';
import test from 'node:test';
import { allocateReturn, replenishment, servedStatus, transmitDeadline, validateRequisitionLines, yearNumber } from './pharmacy-flow-rules';

test('Demande de service : lignes valides, sans doublon', () => {
  assert.throws(() => validateRequisitionLines([]), /au moins/);
  assert.throws(() => validateRequisitionLines([{ medicationId: 'a', quantity: 0 }]), /Quantité/);
  assert.throws(() => validateRequisitionLines([{ medicationId: 'a', quantity: 1 }, { medicationId: 'a', quantity: 2 }]), /deux fois/);
  assert.deepEqual(validateRequisitionLines([{ medicationId: ' a ', quantity: '3' }]), [{ medicationId: 'a', quantity: 3 }]);
});

test('Demande de service : statut après service et quantité à recommander', () => {
  assert.equal(servedStatus([{ requested: 10, served: 10 }]), 'SERVIE');
  assert.equal(servedStatus([{ requested: 10, served: 4 }]), 'PARTIELLE');
  assert.equal(servedStatus([{ requested: 10, served: 0 }]), 'REFUSEE');
  assert.equal(replenishment(20, 7), 13);
  assert.equal(replenishment(20, 25), 0);
});

test('Retour : réparti sur les lots délivrés, jamais au-delà du délivré', () => {
  assert.deepEqual(allocateReturn(5, [{ lotId: 'L2', outstanding: 3 }, { lotId: 'L1', outstanding: 4 }]), [{ lotId: 'L2', quantity: 3 }, { lotId: 'L1', quantity: 2 }]);
  assert.throws(() => allocateReturn(8, [{ lotId: 'L2', outstanding: 3 }, { lotId: 'L1', outstanding: 4 }]), /supérieure/);
});

test('Pharmacovigilance : délais de transmission ICH E2A', () => {
  const now = new Date('2026-12-09T00:00:00Z');
  assert.equal(transmitDeadline(['DECES'], now)?.toISOString(), '2026-12-16T00:00:00.000Z');
  assert.equal(transmitDeadline(['HOSPITALISATION'], now)?.toISOString(), '2026-12-24T00:00:00.000Z');
  assert.equal(transmitDeadline([], now), null);
  assert.equal(yearNumber('PV', 2026, 12), 'PV-2026-00012');
});
