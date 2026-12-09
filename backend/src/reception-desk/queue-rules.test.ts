import assert from 'node:assert/strict';
import test from 'node:test';
import { code39, localDay, nextTicket, ticketLabel } from './queue-rules';

test('tickets d’appel : libellé, priorité, jour local', () => {
  assert.equal(ticketLabel('CAISSE', 7), 'C-007');
  const next = nextTicket([{ number: 1, priority: false, status: 'CALLED' }, { number: 2, priority: false, status: 'WAITING' }, { number: 5, priority: true, status: 'WAITING' }]);
  assert.equal(next?.number, 5);
  assert.equal(nextTicket([{ number: 1, priority: false, status: 'SERVED' }]), null);
  assert.equal(localDay(new Date('2026-12-08T23:30:00Z')), '2026-12-09');
});

test('code 39 : 9 éléments par caractère, séparateurs', () => {
  const widths = code39('AB1');
  assert.equal(widths.length, 5 * 9 + 4);
  assert.equal(widths.filter((w) => w === 3).length, 5 * 3);
});
