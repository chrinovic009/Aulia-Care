import assert from 'node:assert/strict';
import test from 'node:test';
import { MODULE_KEYS, moduleForApiPath, moduleRequiredFor, moduleForUnitKind, SIZE_PRESETS, validateModules } from './care-modules.catalog';

test('modules : chemins d’API, essentiels toujours servis', () => {
  assert.equal(moduleForApiPath('/api/microbiology/bench'), 'MICROBIOLOGIE');
  assert.equal(moduleForApiPath('/operations/blood-bank/x'), 'BANQUE_SANG');
  assert.equal(moduleForApiPath('/operations/ambulance/e1/track'), 'AMBULANCE');
  assert.equal(moduleForApiPath('/operations/inventories'), 'PHARMACIE');
  assert.equal(moduleForApiPath('/indicators/beds'), 'HOSPITALISATION');
  assert.equal(moduleForApiPath('/indicators?from=1'), 'PILOTAGE');
  assert.equal(moduleForApiPath('/patients/123'), null);
  assert.equal(moduleForApiPath('/consultations'), null);
  assert.equal(moduleForApiPath('/billing/invoices'), null);
  assert.equal(moduleForApiPath('/laboratory-catalogue-x'), null);
  assert.equal(moduleRequiredFor('/hospitalizations/1', 'GET'), null);
  assert.equal(moduleRequiredFor('/hospitalizations', 'POST'), 'HOSPITALISATION');
  assert.equal(moduleRequiredFor('/morgue', 'GET'), 'MORGUE');
  assert.equal(moduleForUnitKind('DIALYSIS'), 'DIALYSE');
  assert.equal(moduleForUnitKind('CONSULTATION'), null);
});

test('modules : dépendances et préréglages cohérents', () => {
  assert.throws(() => validateModules(['MICROBIOLOGIE']), /Laboratoire/);
  assert.throws(() => validateModules(['INTEROP']), /au moins/);
  assert.throws(() => validateModules(['INCONNU']), /inconnus/);
  assert.deepEqual(validateModules(['LABORATOIRE', 'INTEROP', 'LABORATOIRE']), ['LABORATOIRE', 'INTEROP']);
  for (const preset of Object.values(SIZE_PRESETS)) assert.doesNotThrow(() => validateModules(preset.modules));
  assert.equal(SIZE_PRESETS.HOPITAL_REFERENCE.modules.length, MODULE_KEYS.length);
});
