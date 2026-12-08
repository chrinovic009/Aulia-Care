import assert from 'node:assert/strict';
import test from 'node:test';
import { describeServerError } from './api-error';

test('Les erreurs de base de données deviennent des explications compréhensibles', () => {
  const duplicate = describeServerError({ name: 'PrismaClientKnownRequestError', code: 'P2002', meta: { target: ['clinicId', 'name'] } });
  assert.equal(duplicate.status, 409);
  assert.equal(duplicate.code, 'DUPLICATE');
  assert.match(duplicate.message, /même nom/);
  assert.equal(describeServerError({ code: 'P2025' }).code, 'NOT_FOUND');
  assert.equal(describeServerError({ code: 'P2003' }).status, 409);
  assert.equal(describeServerError({ code: 'P2021' }).code, 'DATABASE_OUTDATED');
  assert.equal(describeServerError({ name: 'PrismaClientInitializationError', message: "Can't reach database server" }).code, 'DATABASE_UNAVAILABLE');
  assert.equal(describeServerError({ message: 'new row violates row-level security policy for table "Invoice"' }).status, 403);
});

test('Une erreur inattendue reste une erreur serveur, sans détail technique', () => {
  const answer = describeServerError(new TypeError('Cannot read properties of undefined (reading \'id\')'));
  assert.equal(answer.status, 500);
  assert.equal(answer.code, 'INTERNAL');
  assert.doesNotMatch(answer.message, /undefined|TypeError/);
});
