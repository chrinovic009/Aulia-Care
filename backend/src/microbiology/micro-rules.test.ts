import assert from 'node:assert/strict';
import test from 'node:test';
import { normaliseSusceptibility, resistanceFlags, resistanceRates, urineSignificant } from './micro-rules';

test('antibiogramme : saisie, BMR', () => {
  const rows = normaliseSusceptibility([{ antibiotic: 'Ceftriaxone', sir: 'r', value: 12 }, { antibiotic: 'Imipénème', sir: 'S', value: 28 }]);
  assert.equal(rows[0].sir, 'R');
  assert.throws(() => normaliseSusceptibility([{ antibiotic: 'A', sir: 'X' }]), /S, I ou R/);
  assert.throws(() => normaliseSusceptibility([{ antibiotic: 'A', sir: 'S' }, { antibiotic: 'a', sir: 'R' }]), /deux fois/);
  assert.deepEqual(resistanceFlags('Escherichia coli', rows), ['BLSE_SUSPECTEE']);
  assert.deepEqual(resistanceFlags('Klebsiella pneumoniae', normaliseSusceptibility([{ antibiotic: 'Méropénème', sir: 'R' }])), ['RESISTANCE_CARBAPENEMES']);
  assert.deepEqual(resistanceFlags('Staphylococcus aureus', normaliseSusceptibility([{ antibiotic: 'Céfoxitine', sir: 'R' }])), ['SARM']);
  assert.equal(urineSignificant('Escherichia coli', 1e4), true);
  assert.equal(urineSignificant('Klebsiella', 1e4), false);
});

test('taux de résistance locaux : premier isolat par patient', () => {
  const s = (sir: 'S' | 'R') => [{ antibiotic: 'Ciprofloxacine', method: 'DISQUE' as const, value: null, sir }];
  const rates = resistanceRates([
    { patientId: 'p1', organism: 'E. coli', susceptibility: s('R') }, { patientId: 'p1', organism: 'E. coli', susceptibility: s('S') },
    { patientId: 'p2', organism: 'E. coli', susceptibility: s('S') },
  ]);
  assert.deepEqual(rates, [{ organism: 'E. coli', antibiotic: 'Ciprofloxacine', tested: 2, resistant: 1, rate: 50 }]);
});
