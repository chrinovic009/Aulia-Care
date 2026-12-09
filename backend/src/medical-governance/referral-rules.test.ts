import test from 'node:test';
import assert from 'node:assert/strict';
import { canonicalTarget, canTake, decisionAllowed, escalationDue, MIDWIFERY, opinionHash, practisedSpecialty, unavailabilityBlocks, urgentEscalationMinutes } from './referral-rules';

test('the practised specialty is the canonical label; midwives share one label', () => {
  assert.equal(practisedSpecialty({ primaryRole: 'PHYSICIAN', specialty: 'cardiologie' }), 'Cardiologie');
  assert.equal(practisedSpecialty({ primaryRole: 'SURGEON', specialty: 'Chirurgie générale' }), 'Chirurgie générale');
  assert.equal(practisedSpecialty({ primaryRole: 'MIDWIFE', specialty: null }), MIDWIFERY);
  assert.equal(practisedSpecialty({ primaryRole: 'PHYSICIAN', specialty: 'inconnue' }), null);
  assert.equal(canonicalTarget('neurologie'), 'Neurologie');
  assert.equal(canonicalTarget(MIDWIFERY), MIDWIFERY);
  assert.equal(canonicalTarget('n’importe quoi'), null);
});

test('a named request is taken by its recipient only; a specialty request by any other practitioner of it', () => {
  const named = { recipientId: 'r', targetSpecialty: 'Cardiologie', senderId: 's' };
  assert.equal(canTake(named, { id: 'r', primaryRole: 'PHYSICIAN', specialty: 'Cardiologie' }), true);
  assert.equal(canTake(named, { id: 'x', primaryRole: 'PHYSICIAN', specialty: 'Cardiologie' }), false);
  const pool = { recipientId: null, targetSpecialty: 'Cardiologie', senderId: 's' };
  assert.equal(canTake(pool, { id: 'x', primaryRole: 'PHYSICIAN', specialty: 'cardiologie' }), true);
  assert.equal(canTake(pool, { id: 'y', primaryRole: 'PHYSICIAN', specialty: 'Neurologie' }), false);
  assert.equal(canTake(pool, { id: 's', primaryRole: 'PHYSICIAN', specialty: 'Cardiologie' }), false, 'the sender never takes his own request');
  assert.equal(canTake(pool, { id: 'n', primaryRole: 'NURSE', specialty: 'Cardiologie' }), false);
  assert.equal(canTake({ recipientId: null, targetSpecialty: MIDWIFERY, senderId: 's' }, { id: 'm', primaryRole: 'MIDWIFE', specialty: null }), true);
});

test('decisions follow the request status', () => {
  assert.equal(decisionAllowed('REQUESTED', 'ACCEPT'), true);
  assert.equal(decisionAllowed('ACCEPTED', 'ACCEPT'), false);
  assert.equal(decisionAllowed('ACCEPTED', 'COMPLETE'), true);
  assert.equal(decisionAllowed('ACCEPTED', 'CANCEL'), true);
  assert.equal(decisionAllowed('COMPLETED', 'CANCEL'), false);
  assert.equal(decisionAllowed('REQUESTED', 'COMPLETE'), false);
});

test('only an urgent request still waiting is escalated, once, after the delay', () => {
  const createdAt = new Date('2026-12-09T08:00:00Z');
  const base = { urgency: 'URGENT', status: 'REQUESTED', createdAt, escalatedAt: null };
  assert.equal(escalationDue(base, new Date('2026-12-09T08:29:00Z'), 30), false);
  assert.equal(escalationDue(base, new Date('2026-12-09T08:30:00Z'), 30), true);
  assert.equal(escalationDue({ ...base, urgency: 'ROUTINE' }, new Date('2026-12-09T12:00:00Z'), 30), false);
  assert.equal(escalationDue({ ...base, status: 'ACCEPTED' }, new Date('2026-12-09T12:00:00Z'), 30), false);
  assert.equal(escalationDue({ ...base, escalatedAt: new Date() }, new Date('2026-12-09T12:00:00Z'), 30), false);
  assert.equal(urgentEscalationMinutes(undefined), 30);
  assert.equal(urgentEscalationMinutes('15'), 15);
  assert.equal(urgentEscalationMinutes('1'), 30, 'implausible settings fall back to the default');
});

test('leave always blocks a named request; other absences only an urgent one; unknown staff never', () => {
  assert.equal(unavailabilityBlocks('ON_LEAVE', 'ROUTINE'), true);
  assert.equal(unavailabilityBlocks('OFF_SHIFT', 'ROUTINE'), false);
  assert.equal(unavailabilityBlocks('OFF_SHIFT', 'URGENT'), true);
  assert.equal(unavailabilityBlocks('NOT_STAFF', 'URGENT'), false);
  assert.equal(unavailabilityBlocks(undefined, 'URGENT'), false);
});

test('a signed opinion fingerprint changes with its content', () => {
  const base = { referralId: 'r', signerId: 'u', response: 'Avis signé', signedAt: '2026-12-09T08:00:00.000Z' };
  assert.equal(opinionHash(base), opinionHash({ ...base }));
  assert.notEqual(opinionHash(base), opinionHash({ ...base, response: 'Avis modifié' }));
});
