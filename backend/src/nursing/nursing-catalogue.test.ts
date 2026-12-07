import assert from 'node:assert/strict';
import test from 'node:test';
import { ActValidationError, findAct, NURSING_FAMILIES, NURSING_SERVICES, validateAct } from './nursing-catalogue';
import { activeServices } from './nursing-assignment';

test('catalogue : 18 services répartis en 5 familles, chacun avec ses gestes et ses compétences', () => {
  assert.equal(NURSING_SERVICES.length, 18);
  assert.equal(new Set(NURSING_SERVICES.map((service) => service.code)).size, 18);
  for (const service of NURSING_SERVICES) {
    assert.ok(NURSING_FAMILIES[service.family], `${service.code} : famille connue`);
    assert.ok(service.acts.length >= 2, `${service.code} : au moins deux gestes`);
    assert.ok(service.competencies.length >= 3, `${service.code} : compétences listées`);
    const codes = service.acts.map((act) => act.code);
    assert.equal(new Set(codes).size, codes.length, `${service.code} : gestes uniques`);
    for (const act of service.acts) {
      const keys = act.fields.map((field) => field.key);
      assert.equal(new Set(keys).size, keys.length, `${service.code}/${act.code} : champs uniques`);
      for (const key of [...(act.compute?.plus ?? []), ...(act.compute?.minus ?? [])]) assert.ok(keys.includes(key), `${act.code} : ${key} existe`);
    }
  }
  for (const family of Object.keys(NURSING_FAMILIES)) assert.ok(NURSING_SERVICES.some((service) => service.family === family), `${family} a des services`);
});

test('geste : les valeurs sont typées, bornées et les alertes détectées', () => {
  const vitals = findAct('INTERNAL_MEDICINE', 'VITALS');
  assert.ok(vitals);
  const result = validateAct(vitals, { temperature: '39,2', spo2: 88, consciousness: 'A', unknown: 'ignored', notes: '  RAS  ' });
  assert.deepEqual(result.values, { temperature: 39.2, spo2: 88, consciousness: 'A', notes: 'RAS' });
  assert.equal(result.alerts.length, 2);
  assert.match(result.alerts.join(' '), /Température élevée/);
  assert.match(result.alerts.join(' '), /Saturation .* basse/);
  assert.throws(() => validateAct(vitals, { temperature: 60 }), ActValidationError);
  assert.throws(() => validateAct(vitals, { consciousness: 'Z' }), /Choix invalide/);
});

test('geste : une check-list obligatoire doit être complète', () => {
  const checklist = findAct('OPERATING_ROOM', 'SAFETY_CHECKLIST');
  assert.ok(checklist);
  const all = ['identity', 'site', 'consent', 'anaesthesia', 'allergies', 'bleeding', 'antibiotics', 'team'];
  assert.throws(() => validateAct(checklist, { phase: 'TIME_OUT', checks: all.slice(1) }), /incomplète : Identité du patient confirmée/);
  assert.deepEqual(validateAct(checklist, { phase: 'TIME_OUT', checks: all }).alerts, []);
});

test('geste : les scores et bilans sont calculés côté serveur', () => {
  const glasgow = findAct('EMERGENCY', 'GLASGOW');
  assert.ok(glasgow);
  const low = validateAct(glasgow, { eyes: '2', verbal: '2', motor: '4' });
  assert.equal(low.computed, 8);
  assert.match(low.alerts[0], /Glasgow de 8 ou moins/);
  assert.equal(validateAct(glasgow, { eyes: '4', verbal: '5', motor: '6' }).computed, 15);

  const count = findAct('OPERATING_ROOM', 'SWAB_COUNT');
  assert.ok(count);
  const base = { intervention: 'Césarienne', swabsStart: 20, instrumentsStart: 30, instrumentsEnd: 30 };
  assert.deepEqual(validateAct(count, { ...base, swabsEnd: 20 }).alerts, []);
  assert.match(validateAct(count, { ...base, swabsEnd: 19 }).alerts[0], /comptage ne correspond pas/);

  const audit = findAct('INFECTION_CONTROL', 'HAND_HYGIENE_AUDIT');
  assert.ok(audit);
  assert.equal(validateAct(audit, { unit: 'Médecine', observed: 20, compliant: 15 }).computed, 75);
  assert.throws(() => validateAct(audit, { unit: 'Médecine', observed: 10, compliant: 12 }), /ne peut pas dépasser/);
});

test('affectation : service principal, renfort temporaire et service dirigé', () => {
  const now = new Date('2026-12-04T10:00:00Z');
  const future = new Date('2026-12-06T10:00:00Z');
  const past = new Date('2026-12-01T10:00:00Z');
  assert.deepEqual(activeServices(null, now), []);
  assert.deepEqual(
    activeServices({ primaryService: 'EMERGENCY', reinforcementService: 'INTENSIVE_CARE', reinforcementUntil: future, supervisedService: null }, now).map((item) => `${item.code}:${item.origin}`),
    ['EMERGENCY:PRIMARY', 'INTENSIVE_CARE:REINFORCEMENT'],
  );
  assert.deepEqual(
    activeServices({ primaryService: 'EMERGENCY', reinforcementService: 'INTENSIVE_CARE', reinforcementUntil: past, supervisedService: null }, now).map((item) => item.code),
    ['EMERGENCY'],
    'un renfort terminé ne donne plus accès au service',
  );
  assert.deepEqual(
    activeServices({ primaryService: 'HEAD_NURSE', reinforcementService: null, reinforcementUntil: null, supervisedService: 'PEDIATRICS' }, now).map((item) => `${item.code}:${item.origin}`),
    ['HEAD_NURSE:PRIMARY', 'PEDIATRICS:SUPERVISED'],
  );
});
