import assert from 'node:assert/strict';
import test from 'node:test';
import { isOccurrence, occurrenceAttestedBy, occurrences, roundState } from './care-schedule';

const start = new Date('2026-12-08T08:00:00Z');
const at = (minutes: number) => new Date(start.getTime() + minutes * 60_000);
const every4h = { startsAt: start, intervalMinutes: 240, endsAt: null, stoppedAt: null };

test('Constantes toutes les 4 h : les échéances tombent toutes les 4 heures, jusqu’à l’arrêt', () => {
  assert.deepEqual(occurrences(every4h, at(-60), at(13 * 60)).map((date) => date.toISOString()), [
    '2026-12-08T08:00:00.000Z', '2026-12-08T12:00:00.000Z', '2026-12-08T16:00:00.000Z', '2026-12-08T20:00:00.000Z',
  ]);
  const stopped = { ...every4h, stoppedAt: at(9 * 60) };
  assert.equal(occurrences(stopped, at(0), at(24 * 60)).length, 3);
  assert.equal(isOccurrence(every4h, at(240)), true);
  assert.equal(isOccurrence(every4h, at(250)), false);
});

test('Une tournée non attestée passe en retard après le délai de grâce', () => {
  const watch = 30;
  assert.equal(roundState(at(0), at(5), watch), 'PENDING');
  assert.equal(roundState(at(0), at(8), watch), 'OVERDUE', 'grâce de 7 min pour un rythme de 30 min');
  assert.equal(roundState(at(0), at(90), watch, 'DONE'), 'DONE');
});

test('Le geste enregistré atteste la dernière échéance non faite, même un peu en avance', () => {
  const labour = { startsAt: start, intervalMinutes: 30, endsAt: null, stoppedAt: null };
  assert.equal(occurrenceAttestedBy(labour, new Set(), at(62))?.toISOString(), at(60).toISOString());
  assert.equal(occurrenceAttestedBy(labour, new Set([at(60).getTime()]), at(70)), null, 'trop tôt pour la suivante');
  assert.equal(occurrenceAttestedBy(labour, new Set([at(60).getTime()]), at(80))?.toISOString(), at(90).toISOString(), 'un peu en avance pour la suivante');
  assert.equal(occurrenceAttestedBy(labour, new Set(), at(200))?.toISOString(), at(210).toISOString(), 'une ancienne échéance manquée reste manquée');
});
