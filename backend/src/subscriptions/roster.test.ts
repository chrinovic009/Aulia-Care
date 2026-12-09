import assert from 'node:assert/strict';
import test from 'node:test';
import { alignRows, diffRoster, headerColumn, parseRoster } from './roster';

test('Les colonnes du tableau sont reconnues comme les entreprises les écrivent', () => {
  assert.equal(headerColumn('N° Police'), 'policyNumber');
  assert.equal(headerColumn('Matricule'), 'employeeNumber');
  assert.equal(headerColumn('Post-nom'), 'middleName');
  assert.equal(headerColumn('Prénom'), 'firstName');
  assert.equal(headerColumn('NOM'), 'lastName');
  assert.equal(headerColumn('Date de naissance'), 'dateOfBirth');
  assert.equal(headerColumn('Noms et prénoms'), 'lastName');
});

test('La liste du PDF donne les employés, en séparant le nom complet quand il est dans une seule colonne', () => {
  const { employees, warnings } = parseRoster([
    ['GECAMINES SA — Liste des agents couverts — Décembre 2026'],
    ['N°', 'Noms et prénoms', 'Sexe', 'Date de naissance', 'N° Police'],
    ['1', 'KABILA Mwamba Jean', 'M', '12/03/1985', 'GCM 0012'],
    ['2', 'ILUNGA Marie', 'F', '1990-07-01', 'GCM-0013'],
    ['N°', 'Noms et prénoms', 'Sexe', 'Date de naissance', 'N° Police'],
    ['3', 'TSHIBANDA Paul', 'M', '', ''],
    ['', 'Total : 3 agents', '', '', ''],
  ]);
  assert.deepEqual(employees.map((item) => [item.lastName, item.middleName, item.firstName, item.policyNumber, item.gender, item.dateOfBirth]), [
    ['KABILA', 'Mwamba', 'Jean', 'GCM0012', 'M', '1985-03-12'],
    ['ILUNGA', null, 'Marie', 'GCM-0013', 'F', '1990-07-01'],
    ['TSHIBANDA', null, 'Paul', '', 'M', null],
  ]);
  assert.match(warnings[0], /TSHIBANDA Paul : numéro de police absent/);
});

test('Sans tableau reconnu, la réception saisit la liste à la main', () => {
  assert.match(parseRoster([['Bonjour'], ['Rien ici']]).warnings[0], /n’a pas été reconnu/);
});

test('La comparaison avec le mois précédent donne les entrées, les retours, les inchangés et les sorties', () => {
  const registered = [
    { id: 'a', policyNumber: 'P1', firstName: 'A', lastName: 'A', middleName: null, status: 'ACTIVE' as const, patientId: 'pa' },
    { id: 'b', policyNumber: 'P2', firstName: 'B', lastName: 'B', middleName: null, status: 'ACTIVE' as const, patientId: null },
    { id: 'c', policyNumber: 'P3', firstName: 'C', lastName: 'C', middleName: null, status: 'INACTIVE' as const, patientId: null },
  ];
  const diff = diffRoster([
    { lastName: 'A', firstName: 'A', policyNumber: 'p1' },
    { lastName: 'C', firstName: 'C', policyNumber: 'P3' },
    { lastName: 'D', firstName: 'D', policyNumber: 'P4' },
    { lastName: 'D', firstName: 'D', policyNumber: 'P4' },
  ], registered);
  assert.deepEqual(diff.unchanged.map((item) => item.id), ['a']);
  assert.deepEqual(diff.returning.map((item) => item.id), ['c']);
  assert.deepEqual(diff.added.map((item) => item.policyNumber), ['P4']);
  assert.deepEqual(diff.removed.map((item) => item.id), ['b'], 'absent de la liste : devient particulier');
  assert.deepEqual(diff.duplicates, ['P4']);
});

test('Une cellule vide du PDF ne décale pas les colonnes suivantes', () => {
  const rows = alignRows([
    [{ x: 40, text: 'Nom' }, { x: 200, text: 'Prénom' }, { x: 320, text: 'Sexe' }, { x: 400, text: 'N° police' }],
    [{ x: 40, text: 'KABILA' }, { x: 200, text: 'Jean' }, { x: 400, text: 'P-1' }],
  ]);
  assert.deepEqual(rows[1], ['KABILA', 'Jean', '', 'P-1']);
});
