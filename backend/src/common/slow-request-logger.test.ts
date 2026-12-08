import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { slowRequestLogger } from './slow-request-logger';

test('Une requête de plus de 3 s est journalisée avec sa route, sans paramètres', () => {
  const lines: string[] = [];
  const middleware = slowRequestLogger({ warn: (line: string) => lines.push(line) } as never);
  const realNow = Date.now;
  let now = 1_000;
  Date.now = () => now;
  try {
    for (const [elapsed, status] of [[500, 200], [4_200, 200]] as const) {
      const res = Object.assign(new EventEmitter(), { statusCode: status, writableFinished: true });
      let called = false;
      middleware({ method: 'GET', originalUrl: '/api/staffing/services?search=Mama' } as never, res as never, () => { called = true; });
      assert.equal(called, true);
      now += elapsed;
      res.emit('finish');
    }
  } finally {
    Date.now = realNow;
  }
  assert.deepEqual(lines, ['GET /api/staffing/services -> 200 en 4200 ms']);
});
