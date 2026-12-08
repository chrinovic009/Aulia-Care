import assert from 'node:assert/strict';
import test from 'node:test';
import { contentHash, documentNumber, validateContent } from './document-rules';

test('documents médicaux : champs requis, arrêt de travail, consentement', () => {
  assert.throws(() => validateContent('CERTIFICAT_MEDICAL', { constatations: 'x' }), /conclusion/);
  assert.equal(validateContent('ARRET_TRAVAIL', { du: '2026-12-01', au: '2026-12-05', motif: 'Paludisme' }).jours, 5);
  assert.throws(() => validateContent('ARRET_TRAVAIL', { du: '2026-12-05', au: '2026-12-01', motif: 'x' }), /invalide/);
  assert.throws(() => validateContent('ARRET_TRAVAIL', { du: '2026-01-01', au: '2026-06-01', motif: 'x' }), /90 jours/);
  const consent = { acte: 'Césarienne', informationDonnee: true, signataireNom: 'K. Mbuyi', signataireQualite: 'Patiente' };
  assert.throws(() => validateContent('CONSENTEMENT', consent), /Signature/);
  assert.equal(validateContent('CONSENTEMENT', { ...consent, modeSignature: 'PAPIER' }).acte, 'Césarienne');
  assert.ok(validateContent('CONSENTEMENT', { ...consent, signature: 'data:image/png;base64,iVBORw0KGgo=' }).signature);
  assert.throws(() => validateContent('DECLARATION_NAISSANCE', { nomEnfant: 'A', sexe: 'X', dateHeure: 'x', lieu: 'x', nomMere: 'x' }), /Sexe/);
});

test('documents médicaux : numéro et empreinte', () => {
  assert.equal(documentNumber('CR_SORTIE', 2026, 12), 'CRS-2026-000012');
  const base = { kind: 'CM', number: 'CM-2026-000001', patientId: 'p', signedAt: '2026-12-08T10:00:00.000Z', authorId: 'a', content: { a: 1 } };
  assert.notEqual(contentHash(base), contentHash({ ...base, content: { a: 2 } }));
  assert.equal(contentHash({ ...base, content: { b: 1, a: { d: 2, c: 3 } } }), contentHash({ ...base, content: { a: { c: 3, d: 2 }, b: 1 } }));
});
