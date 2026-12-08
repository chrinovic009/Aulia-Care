import assert from 'node:assert/strict';
import test from 'node:test';
import { QUALITY_KINDS, westgard } from './quality-rules';

const run = (kind: string, input: Record<string, unknown>, previousValues?: number[]) => QUALITY_KINDS[kind].evaluate(input, { previousValues });

test('échelles infirmières : Braden, Morse, douleur', () => {
  const braden = run('BRADEN', { perception: 2, humidite: 2, activite: 2, mobilite: 2, nutrition: 2, friction: 1 });
  assert.equal(braden.score, 11); assert.equal(braden.alert, true);
  assert.throws(() => run('BRADEN', { perception: 5 }), /perception/);
  const morse = run('MORSE', { antecedentChute: 1, diagnosticSecondaire: 0, aideMarche: 1, perfusion: 1, demarche: 0, etatMental: 0 });
  assert.equal(morse.score, 60); assert.equal(morse.level, 'ELEVE');
  assert.equal(run('DOULEUR', { echelle: 'FLACC', visage: 1, jambes: 1, activite: 1, cris: 0, consolabilite: 0 }).alert, false);
  assert.equal(run('DOULEUR', { echelle: 'EVA', valeur: 6 }).alert, true);
});

test('Westgard : 1-3s, 2-2s, R-4s, 4-1s, avertissement 1-2s', () => {
  assert.deepEqual(westgard(13.5, 10, 1).violations, ['1-3s']);
  assert.ok(westgard(12.5, 10, 1, [12.2]).violations.includes('2-2s'));
  assert.ok(westgard(12.5, 10, 1, [7.5]).violations.includes('R-4s'));
  assert.ok(westgard(11.2, 10, 1, [11.5, 11.1, 11.3]).violations.includes('4-1s'));
  const warn = westgard(12.3, 10, 1, [10.1]); assert.equal(warn.accepted, true); assert.equal(warn.warning, true);
  assert.equal(run('LAB_QC', { analyte: 'Glucose', niveau: 'N1', valeur: 13.5, moyenne: 10, ecartType: 1 }).alert, true);
});

test('bloc, stérilisation, dialyse, déchets, imagerie', () => {
  const count = run('SURGICAL_COUNT', { temps: 'FIN', secondCompteur: 'IBODE 2', items: [{ nom: 'Compresses', avant: 20, ajoutes: 10, apres: 29 }, { nom: 'Aiguilles', avant: 5, apres: 5 }] });
  assert.equal(count.alert, true); assert.match(count.message ?? '', /Compresses/);
  assert.equal(run('STERILIZATION', { autoclave: 'A1', numeroCycle: '552', sets: ['Boîte césarienne 1'], temperature: 134, dureeMinutes: 18, indicateurChimique: true, bowieDick: true }).alert, false);
  assert.equal(run('STERILIZATION', { autoclave: 'A1', numeroCycle: '553', sets: ['B1'], temperature: 134, dureeMinutes: 18, indicateurChimique: false }).level, 'NON_CONFORME');
  assert.equal(run('DIALYSE_SEROLOGIE', { agHBs: 'POS', vhc: 'NEG', vih: 'NEG' }).alert, true);
  assert.equal(run('DIALYSE_EAU', { chloreTotalMgL: 0.05, bacteriesUfcMl: 120, endotoxinesUiMl: 0.1, conductiviteUsCm: 2 }).alert, true);
  assert.equal(run('DECHETS', { categorie: 'PIQUANTS_COUPANTS', poidsKg: 3, filiere: 'DECHARGE_MUNICIPALE' }).alert, true);
  assert.equal(run('DOSE_IMAGERIE', { modalite: 'SCANNER', region: 'crane', dlp: 1200 }).alert, true);
  assert.equal(run('VACCINATION_VHB', { dose: 4, antiHBs: 5 }).level, 'NON_REPONDEUR');
});
