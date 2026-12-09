import assert from 'node:assert/strict';
import test from 'node:test';
import { antenatalCharge, normalizeAntenatalPricing } from './antenatal-pricing';

test('CPN gratuite : aucune facture, ni à l’ouverture ni aux visites suivantes', () => {
  const free = normalizeAntenatalPricing('FREE', 5000);
  assert.deepEqual(free, { mode: 'FREE', amount: 0 });
  assert.equal(antenatalCharge(free, 'OPEN', 1), null);
  assert.equal(antenatalCharge(free, 'ARRIVAL', 3), null);
});

test('CPN par visite : chaque passage est facturé au prix du jour', () => {
  const pricing = normalizeAntenatalPricing('PER_VISIT', '5000');
  assert.deepEqual(antenatalCharge(pricing, 'OPEN', 1), { label: 'Consultation prénatale — CPN 1', amount: 5000 });
  assert.deepEqual(antenatalCharge(pricing, 'ARRIVAL', 5), { label: 'Consultation prénatale — CPN 5', amount: 5000 });
});

test('CPN au forfait : payé une fois à l’inscription, les visites suivantes sont incluses', () => {
  const pricing = normalizeAntenatalPricing('PER_PREGNANCY', 20000);
  assert.equal(antenatalCharge(pricing, 'OPEN', 1)?.amount, 20000);
  assert.equal(antenatalCharge(pricing, 'ARRIVAL', 2), null);
});

test('Un mode payant exige un prix positif', () => {
  assert.throws(() => normalizeAntenatalPricing('PER_VISIT', 0), /prix de la CPN/);
  assert.throws(() => normalizeAntenatalPricing('EVERY_DAY', 10), /inconnu/);
});
