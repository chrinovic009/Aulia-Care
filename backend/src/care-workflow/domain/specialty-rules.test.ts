import test from 'node:test';
import assert from 'node:assert/strict';
import { activeDialysisPrescription, assertEventProfession, assertSpecialtyClosable, assertStageProgress, SPECIALTY_STAGES } from './specialty-rules';
test('ambulance forbids skipping a stage', () => { assert.throws(() => assertStageProgress('AMBULANCE', 'CALL', 'HANDOVER')); assert.doesNotThrow(() => assertStageProgress('AMBULANCE', 'CALL', 'QUALIFIED')); });
test('ambulance completion requires patient handover', () => { assert.throws(() => assertSpecialtyClosable('AMBULANCE', {}, [])); assert.doesNotThrow(() => assertSpecialtyClosable('AMBULANCE', {}, [{ id:'h', type:'MISSION_STEP', payload:{stage:'HANDOVER'} }])); });
test('dialysis suspended prescription is not active', () => { assert.equal(activeDialysisPrescription({status:'Suspendue'}), false); assert.equal(activeDialysisPrescription({status:'En cours'}), true); });
test('dialysis completion requires all ten intermediate steps and assessments', () => { const events = SPECIALTY_STAGES.DIALYSIS.filter(s => !['ARRIVAL','CLOSURE'].includes(s)).map(stage => ({id:stage,type:'DIALYSIS_STEP',payload:{stage}})); const assessments = ['DIALYSIS_PRE_ASSESSMENT','DIALYSIS_SESSION_PARAMETERS','DIALYSIS_POST_ASSESSMENT'].map(type=>({id:type,type})); assert.throws(()=>assertSpecialtyClosable('DIALYSIS',{},assessments)); assert.doesNotThrow(()=>assertSpecialtyClosable('DIALYSIS',{},[...events,...assessments])); });
test('surgery unresolved problem blocks completion and a correction resolves it', () => { const settings={checklist:[{phase:'SIGN_IN',items:['Identity']}]}; const problem={id:'p',type:'CHECKLIST_ITEM',payload:{phase:'SIGN_IN',item:'Identity',answer:'Problème : identité'}}; assert.throws(()=>assertSpecialtyClosable('SURGERY',settings,[problem])); assert.doesNotThrow(()=>assertSpecialtyClosable('SURGERY',settings,[problem,{id:'c',correctsEventId:'p',type:'CHECKLIST_ITEM',payload:{phase:'SIGN_IN',item:'Identity',answer:'Fait'}}])); });
test('reception and nurse cannot prescribe dialysis', () => { for(const role of ['RECEPTIONIST','NURSE','DIALYSIS_STAFF']) assert.throws(()=>assertEventProfession(role,'DIALYSIS_PRESCRIPTION')); assert.doesNotThrow(()=>assertEventProfession('PHYSICIAN','DIALYSIS_PRESCRIPTION')); });
test('midwife may document birth while paramedic may not',()=>{assert.doesNotThrow(()=>assertEventProfession('MIDWIFE','BIRTH'));assert.throws(()=>assertEventProfession('PARAMEDIC','BIRTH'));});
test('nurse cannot perform anesthetic or incision step',()=>{assert.throws(()=>assertEventProfession('NURSE','SURGERY_STEP',{stage:'ANESTHESIA'}));assert.throws(()=>assertEventProfession('NURSE','SURGERY_STEP',{stage:'INCISION'}));});
test('sortie de SSPI : Aldrete ≥ 9 ou motif écrit', () => {
  assert.throws(() => assertEventProfession('ANESTHESIOLOGIST', 'SSPI_DISCHARGE', { aldrete: 7 }), /Aldrete/);
  assert.throws(() => assertEventProfession('ANESTHESIOLOGIST', 'SSPI_DISCHARGE', {}), /Aldrete/);
  assert.doesNotThrow(() => assertEventProfession('ANESTHESIOLOGIST', 'SSPI_DISCHARGE', { aldrete: 9 }));
  assert.doesNotThrow(() => assertEventProfession('ANESTHESIOLOGIST', 'SSPI_DISCHARGE', { aldrete: 6, overrideReason: 'Transfert en réanimation, intubé' }));
});
