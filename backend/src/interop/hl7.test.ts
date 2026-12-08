import assert from 'node:assert/strict';
import test from 'node:test';
import { buildOrm, parseOru } from './hl7';

test('HL7 ORU : résultats par échantillon', () => {
  const message = ['MSH|^~\\&|BC5000|LABO|AULIA||20261208101500||ORU^R01|1|P|2.5', 'PID|1||P1', 'OBR|1||S-0042|NFS', 'OBX|1|NM|WBC^Leucocytes||7,2|10*9/L|4-10|N', 'OBX|2|NM|HGB^Hémoglobine||9.1|g/dL|12-16|L', 'OBR|2||S-0043|GLY', 'OBX|1|NM|GLU^Glucose||1.10|g/L|0.7-1.1|H'].join('\r');
  const orders = parseOru(message);
  assert.equal(orders.length, 2);
  assert.equal(orders[0].specimen, 'S-0042');
  assert.deepEqual(orders[0].observations[0], { code: 'WBC', name: 'Leucocytes', value: '7,2', numeric: 7.2, units: '10*9/L', range: '4-10', flag: 'N' });
  assert.equal(orders[1].observations[0].flag, 'H');
  assert.throws(() => parseOru('PID|1'), /MSH/);
});

test('HL7 ORM : commande pour la modalité', () => {
  const orm = buildOrm({ accession: 'IMG1', patientId: 'P1', lastName: 'Kabeya', firstName: 'Jean|x', birthDate: new Date('1980-02-03T00:00:00Z'), sex: 'M', modality: 'CT', procedure: 'Scanner cérébral', scheduledAt: new Date('2026-12-08T10:00:00Z'), facility: 'Aulia' }, new Date('2026-12-08T09:00:00Z'));
  assert.match(orm, /^MSH\|\^~\\&\|AULIA\|Aulia\|RIS\|\|20261208090000\|\|ORM\^O01/);
  assert.match(orm, /PID\|1\|\|P1\|\|Kabeya\^Jean x\|\|19800203\|M/);
});
