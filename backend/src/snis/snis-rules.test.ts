import assert from 'node:assert/strict';
import test from 'node:test';
import { ageBand, priorityDisease, sexCode, toDhis2Csv, toReadableCsv } from './snis-rules';

test('SNIS : tranches d’âge, sexe, maladies prioritaires', () => {
  const at = new Date('2026-11-15T00:00:00Z');
  assert.equal(ageBand(new Date('2026-03-01T00:00:00Z'), at), '0-11M');
  assert.equal(ageBand(new Date('2025-11-16T00:00:00Z'), at), '0-11M');
  assert.equal(ageBand(new Date('2025-11-15T00:00:00Z'), at), '1-4A');
  assert.equal(ageBand(new Date('2011-11-15T00:00:00Z'), at), '15-24A');
  assert.equal(ageBand(new Date('1960-01-01T00:00:00Z'), at), '50A+');
  assert.equal(sexCode('Féminin'), 'F'); assert.equal(sexCode('M'), 'M'); assert.equal(sexCode(''), 'ND');
  assert.equal(priorityDisease('B50.9'), 'PALU');
  assert.equal(priorityDisease('A01.0'), 'TYPH');
  assert.equal(priorityDisease('A00.1'), 'CHOL');
  assert.equal(priorityDisease('K35'), null);
});

test('SNIS : exports CSV lisible et DHIS2', () => {
  const values = [{ code: 'CONS_TOTAL', section: 'Consultations', label: 'Consultations, total', value: 12 }, { code: 'PALU', section: 'Maladies', label: 'Paludisme, cas', value: 3 }];
  assert.match(toReadableCsv(values, '202611'), /202611,Consultations,CONS_TOTAL,"?Consultations, total"?,12/);
  const { csv, unmapped } = toDhis2Csv(values, { CONS_TOTAL: { dataElement: 'abc123', categoryOptionCombo: 'coc1' } }, 'OU1', '202611');
  assert.equal(csv.split('\n')[1], 'abc123,202611,OU1,coc1,,12');
  assert.deepEqual(unmapped, ['PALU']);
});
