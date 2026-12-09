import assert from 'node:assert/strict';
import test from 'node:test';
import { addWorkingDays, canMoveEvent, complaintDeadlines, eventDeadlines, netPromoterScore, validateSurvey } from './safety-rules';

test('événements indésirables : échéances et circuit', () => {
  const at = new Date('2026-12-08T10:00:00Z');
  const serious = eventDeadlines(4, at);
  assert.equal(serious.serious, true);
  assert.equal(serious.directionNoticeBy?.toISOString(), '2026-12-10T10:00:00.000Z');
  assert.equal(eventDeadlines(2, at).directionNoticeBy, null);
  assert.equal(canMoveEvent('DECLARE', 'EN_ANALYSE'), true);
  assert.equal(canMoveEvent('CLOS', 'EN_ANALYSE'), false);
});

test('plaintes : jours ouvrés ; satisfaction : NPS et validation', () => {
  assert.equal(addWorkingDays(new Date('2026-12-11T09:00:00Z'), 2).toISOString().slice(0, 10), '2026-12-15');
  assert.equal(complaintDeadlines(new Date('2026-12-01T00:00:00Z')).answerBy.toISOString().slice(0, 10), '2026-12-16');
  assert.equal(netPromoterScore([10, 9, 8, 3]), 25);
  assert.equal(netPromoterScore([]), null);
  assert.deepEqual(validateSurvey({ accueil: 5, soins: '4' }, 9), { items: { accueil: 5, soins: 4 }, recommendation: 9 });
  assert.throws(() => validateSurvey({ accueil: 6 }, 9), /1 à 5/);
  assert.throws(() => validateSurvey({}, 9), /Au moins/);
});
