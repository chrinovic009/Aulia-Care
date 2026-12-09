import assert from 'node:assert/strict';
import test from 'node:test';
import { bagIssuable, haversineKm, nextMaintenance, trackKm, transportFare, variances } from './operations-rules';

test('ambulance : distance, trajet, tarif', () => {
  const lubumbashi = { lat: -11.6609, lng: 27.4794 }; const likasi = { lat: -10.9814, lng: 26.7333 };
  const km = haversineKm(lubumbashi, likasi);
  assert.ok(km > 105 && km < 115);
  const t0 = new Date('2026-12-08T10:00:00Z');
  assert.equal(trackKm([{ ...lubumbashi, at: t0 }, { lat: -11.65, lng: 27.48, at: new Date(t0.getTime() + 120_000) }, { ...likasi, at: new Date(t0.getTime() + 180_000) }]), 1.2);
  assert.equal(transportFare({ baseFee: 50000, perKm: 2000, includedKm: 5, nightSurchargePct: 20 }, 15, false), 70000);
  assert.equal(transportFare({ baseFee: 50000, perKm: 2000, includedKm: 5, nightSurchargePct: 20 }, 15, true), 84000);
});

test('maintenance, banque de sang, inventaire', () => {
  assert.equal(nextMaintenance(new Date('2026-01-01T00:00:00Z'), 90).toISOString().slice(0, 10), '2026-04-01');
  const bag = { status: 'AVAILABLE', expiresAt: new Date('2026-12-20'), reservedForPatientId: null, group: 'O+', product: 'CGR' };
  const now = new Date('2026-12-08');
  assert.equal(bagIssuable(bag, { patientId: 'p', group: 'O+', product: 'CGR' }, now), null);
  assert.match(bagIssuable({ ...bag, status: 'RESERVED', reservedForPatientId: 'x' }, { patientId: 'p', group: 'O+', product: 'CGR' }, now) ?? '', /réservée/);
  assert.match(bagIssuable(bag, { patientId: 'p', group: 'A+', product: 'CGR' }, now) ?? '', /ne correspond pas/);
  assert.match(bagIssuable(bag, { patientId: 'p', group: 'O+', product: 'CGR' }, new Date('2027-01-01')) ?? '', /périmée/);
  assert.deepEqual(variances([{ expected: 10, counted: 8, unitPrice: 500 }]).map((row) => [row.variance, row.value]), [[-2, -1000]]);
});
