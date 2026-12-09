import assert from 'node:assert/strict';
import test from 'node:test';
import { isCompatible, nextBalance } from './register-rules';

test('registre des stupéfiants : solde, inventaire, jamais négatif', () => {
  assert.equal(nextBalance(0, 'RECEPTION', 10), 10);
  assert.equal(nextBalance(10, 'DISPENSE', 3), 7);
  assert.equal(nextBalance(7, 'INVENTORY', 6), 6);
  assert.throws(() => nextBalance(2, 'DISPENSE', 3), /insuffisant/);
  assert.throws(() => nextBalance(2, 'DISPENSE', 0));
});

test('transfusion : compatibilité ABO/Rh selon le produit', () => {
  assert.equal(isCompatible('CGR', 'O-', 'AB+'), true);
  assert.equal(isCompatible('CGR', 'A+', 'O+'), false);
  assert.equal(isCompatible('CGR', 'O+', 'O-'), false);
  assert.equal(isCompatible('CGR', 'B-', 'AB-'), true);
  assert.equal(isCompatible('SANG_TOTAL', 'O-', 'A+'), false);
  assert.equal(isCompatible('PFC', 'AB+', 'O-'), true);
  assert.equal(isCompatible('PFC', 'O+', 'A+'), false);
});
