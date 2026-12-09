import assert from 'node:assert/strict';
import test from 'node:test';
import { billableOfferings, buildOfferingTree, depthUnder, normalizeOffering, normalizeOfferingPatch, OfferingRow, offeringLabel } from './care-offering-tree';

const row = (id: string, parentId: string | null, name: string, price: number | null = null, active = true, position = 0): OfferingRow =>
  ({ id, parentId, name, code: null, description: null, price, active, position });

const surgery = [
  row('visc', null, 'Chirurgie viscérale et digestive'),
  row('ortho', null, 'Chirurgie orthopédique', null, true, 1),
  row('appendix', 'visc', 'Appendicectomie', 350000),
  row('hernia', 'visc', 'Cure de hernie', 250000),
  row('lap', 'visc', 'Cœlioscopie'),
  row('chole', 'lap', 'Cholécystectomie cœlioscopique', 600000),
  row('cast', 'ortho', 'Plâtre', 40000),
  row('plate', 'ortho', 'Ostéosynthèse', 800000, false),
];

test('L’arbre suit l’organisation du service : sous-services, sous-sous-services et leurs prix', () => {
  const tree = buildOfferingTree(surgery);
  assert.deepEqual(tree.map((node) => node.name), ['Chirurgie viscérale et digestive', 'Chirurgie orthopédique']);
  const visc = tree[0];
  assert.deepEqual(visc.children.map((node) => node.name), ['Appendicectomie', 'Cœlioscopie', 'Cure de hernie']);
  const chole = visc.children[1].children[0];
  assert.equal(chole.depth, 3);
  assert.equal(offeringLabel(chole.path), 'Chirurgie viscérale et digestive › Cœlioscopie › Cholécystectomie cœlioscopique');
});

test('Seuls les services actifs, dont toute la branche est active, et tarifés se facturent', () => {
  const billable = billableOfferings(surgery).map((node) => node.id).sort();
  assert.deepEqual(billable, ['appendix', 'cast', 'chole', 'hernia']);
  const closedBranch = surgery.map((item) => (item.id === 'visc' ? { ...item, active: false } : item));
  assert.deepEqual(billableOfferings(closedBranch).map((node) => node.id), ['cast']);
});

test('Un service sans tarif reste possible (soins infirmiers, regroupement)', () => {
  assert.equal(normalizeOffering({ name: '  Soins   infirmiers ', price: '' }).price, null);
  assert.equal(normalizeOffering({ name: 'Plâtre', price: '40000', code: 'pl-1' }).code, 'PL-1');
  assert.throws(() => normalizeOffering({ name: '' }), /nom du service/);
  assert.throws(() => normalizeOffering({ name: 'Plâtre', price: -5 }), /montant positif/);
  assert.deepEqual(normalizeOfferingPatch({ price: null }), { price: null });
});

test('La profondeur se compte depuis le haut de l’unité', () => {
  assert.equal(depthUnder(surgery, null), 1);
  assert.equal(depthUnder(surgery, 'visc'), 2);
  assert.equal(depthUnder(surgery, 'lap'), 3);
});
