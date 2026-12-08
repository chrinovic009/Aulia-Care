import assert from 'node:assert/strict';
import test from 'node:test';
import { ageBucket, expectedCash, toCdf } from './cash-rules';

test('caisse : conversion USD au taux du jour, refus sans taux', () => {
  assert.equal(toCdf(10, 'USD', 2850), 28500);
  assert.equal(toCdf(1500, 'CDF', null), 1500);
  assert.throws(() => toCdf(10, 'USD', null), /taux/);
  assert.throws(() => toCdf(0, 'CDF', null));
});

test('caisse : montant attendu par devise et ancienneté des créances', () => {
  const expected = expectedCash({ CDF: 50000, USD: 20 }, [
    { currency: 'CDF', amount: 15000, direction: 'IN' }, { currency: 'USD', amount: 10, direction: 'IN' }, { currency: 'CDF', amount: 5000, direction: 'OUT' },
  ]);
  assert.deepEqual(expected, { CDF: 60000, USD: 30 });
  const now = new Date('2026-12-08T00:00:00Z');
  assert.equal(ageBucket(new Date('2026-12-01T00:00:00Z'), now), '0-30');
  assert.equal(ageBucket(new Date('2026-08-01T00:00:00Z'), now), '90+');
});
