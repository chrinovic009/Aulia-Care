import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_REMINDER, normalisePhone, render, retryDelayMs } from './messaging-rules';

test('SMS : numéros RDC, gabarit, relances', () => {
  assert.equal(normalisePhone('0848 621 712'), '+243848621712');
  assert.equal(normalisePhone('+243 99 123 4567'), '+243991234567');
  assert.equal(normalisePhone('00243991234567'), '+243991234567');
  assert.equal(normalisePhone('243991234567'), '+243991234567');
  assert.equal(normalisePhone('123'), null);
  assert.match(render(DEFAULT_REMINDER, { prenom: 'Marie', etablissement: 'Clinique', date: '09/12/2026', heure: '10:30' }), /^Bonjour Marie, rappel .* le 09\/12\/2026 à 10:30\./);
  assert.equal(render('{a} {inconnu} b', { a: 'x' }), 'x b');
  assert.equal(retryDelayMs(1), 300_000); assert.equal(retryDelayMs(3), null);
});
