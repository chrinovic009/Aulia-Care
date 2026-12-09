import assert from 'node:assert/strict';
import test from 'node:test';
import { dischargeBlockers, noteHash, validateNote, visitDue } from './inpatient-rules';

const signed = (...kinds: string[]) => new Set(kinds);

test('Note d’évolution : synthèse et conduite à tenir obligatoires, addendum lié à une note', () => {
  assert.throws(() => validateNote({ assessment: '', plan: 'Poursuivre' }), /synthèse/);
  assert.throws(() => validateNote({ assessment: 'Pneumopathie en amélioration', plan: '' }), /conduite/);
  assert.throws(() => validateNote({ kind: 'ADDENDUM', assessment: 'Correction', plan: 'Idem' }), /addendum/i);
  assert.throws(() => validateNote({ kind: 'VISITE', assessment: 'Correction', plan: 'Idem', correctsId: 'x' }), /addendum/i);
  const note = validateNote({ kind: 'INCONNU', assessment: ' Apyrétique ', plan: 'Relais per os' });
  assert.equal(note.kind, 'VISITE');
  assert.equal(note.assessment, 'Apyrétique');
});

test('Note d’évolution : l’empreinte change si le contenu change', () => {
  const note = validateNote({ assessment: 'Stable', plan: 'Sortie demain' });
  const base = { ...note, hospitalizationId: 'h', authorId: 'a', writtenAt: '2026-12-09T08:00:00.000Z' };
  assert.notEqual(noteHash(base), noteHash({ ...base, plan: 'Sortie ce jour' }));
});

test('Sortie à domicile : compte rendu et ordonnance (ou attestation sans traitement)', () => {
  assert.equal(dischargeBlockers('DOMICILE', { signedKinds: signed(), noDischargeTreatment: false, deathRecorded: false, reason: 'Guérison' }).length, 2);
  assert.deepEqual(dischargeBlockers('DOMICILE', { signedKinds: signed('CR_SORTIE', 'ORDONNANCE_SORTIE'), noDischargeTreatment: false, deathRecorded: false, reason: 'Guérison' }), []);
  assert.deepEqual(dischargeBlockers('DOMICILE', { signedKinds: signed('CR_SORTIE'), noDischargeTreatment: true, deathRecorded: false, reason: 'Guérison' }), []);
});

test('Sortie : transfert, contre avis, décès, évasion', () => {
  assert.match(dischargeBlockers('TRANSFERT_EXTERNE', { signedKinds: signed('CR_SORTIE'), noDischargeTreatment: false, deathRecorded: false, reason: 'Transfert CHU' }).join(), /liaison/);
  assert.match(dischargeBlockers('CONTRE_AVIS', { signedKinds: signed(), noDischargeTreatment: false, deathRecorded: false, reason: 'Refus' }).join(), /Décharge/);
  assert.deepEqual(dischargeBlockers('CONTRE_AVIS', { signedKinds: signed('DECHARGE_CONTRE_AVIS'), noDischargeTreatment: false, deathRecorded: false, reason: 'Refus' }), []);
  assert.match(dischargeBlockers('DECES', { signedKinds: signed(), noDischargeTreatment: false, deathRecorded: false, reason: 'Décès' }).join(), /décès/);
  assert.match(dischargeBlockers('EVASION', { signedKinds: signed(), noDischargeTreatment: false, deathRecorded: false, reason: 'Parti' }).join(), /évasion/);
  assert.deepEqual(dischargeBlockers('DOMICILE', { signedKinds: signed('CR_SORTIE', 'ORDONNANCE_SORTIE'), noDischargeTreatment: false, deathRecorded: false, reason: null }), []);
});

test('Visite du jour : due si aucune note depuis le début de la journée', () => {
  const dayStart = new Date('2026-12-09T00:00:00Z');
  assert.equal(visitDue(null, dayStart, new Date('2026-12-08T10:00:00Z')), true);
  assert.equal(visitDue(new Date('2026-12-09T08:00:00Z'), dayStart, new Date('2026-12-08T10:00:00Z')), false);
  assert.equal(visitDue(null, dayStart, new Date('2026-12-09T09:00:00Z')), false);
});
