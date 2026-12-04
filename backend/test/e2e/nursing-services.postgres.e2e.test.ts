import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { PrismaClient, RoleSlug } from '@prisma/client';
import { ClinicContextService } from '../../src/core/clinic-context.service';
import { NursingService } from '../../src/nursing/nursing.service';

const databaseUrl = process.env.TEST_DATABASE_URL;

test('PostgreSQL : chaque infirmier enregistre les gestes de ses services, et seulement eux', { skip: !databaseUrl }, async () => {
  if (!databaseUrl) return;
  const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  const nursing = new NursingService(prisma as never, new ClinicContextService(prisma as never));
  const suffix = randomUUID().slice(0, 10);
  const clinicIds: string[] = [];
  const user = (clinicId: string, role: RoleSlug, name: string) => prisma.user.create({
    data: { clinicId, primaryRole: role, email: `${name}-${suffix}@e2e.local`, username: `${name}-${suffix}`, displayName: name, firstName: name, lastName: 'E2E', passwordHash: 'x' },
  });
  try {
    const clinic = await prisma.clinic.create({ data: { name: `Soins ${suffix}`, timezone: 'Africa/Lubumbashi' } });
    const other = await prisma.clinic.create({ data: { name: `Autre ${suffix}`, timezone: 'Africa/Lubumbashi' } });
    clinicIds.push(clinic.id, other.id);
    const admin = await user(clinic.id, RoleSlug.ADMIN, 'admin');
    const nurse = await user(clinic.id, RoleSlug.NURSE, 'urgences');
    const colleague = await user(clinic.id, RoleSlug.NURSE, 'pediatrie');
    const head = await user(clinic.id, RoleSlug.NURSE, 'chef');
    const cashier = await user(clinic.id, RoleSlug.CASHIER, 'caisse');
    const patient = await prisma.patient.create({ data: { clinicId: clinic.id, firstName: 'Patient', lastName: suffix, gender: 'F', dateOfBirth: new Date('1990-05-01') } });
    const foreignPatient = await prisma.patient.create({ data: { clinicId: other.id, firstName: 'Ailleurs', lastName: suffix, gender: 'M', dateOfBirth: new Date('1980-01-01') } });
    const as = (id: string) => ({ userId: id });

    // Without an assignment a nurse records nothing.
    await assert.rejects(() => nursing.record({ service: 'EMERGENCY', actCode: 'TRIAGE', patientId: patient.id, values: { level: '3', complaint: 'Fièvre' } }, as(nurse.id)), ForbiddenException);

    // The administration assigns the services; only a nurse receives one.
    await assert.rejects(() => nursing.assign(cashier.id, { primaryService: 'EMERGENCY' }, as(admin.id)), BadRequestException);
    await assert.rejects(() => nursing.assign(nurse.id, { primaryService: 'EMERGENCY' }, as(colleague.id)), ForbiddenException);
    await assert.rejects(() => nursing.assign(nurse.id, { primaryService: 'EMERGENCY', reinforcementService: 'INTENSIVE_CARE' }, as(admin.id)), /jusqu’à quand/);
    const until = new Date(Date.now() + 2 * 86_400_000).toISOString();
    const assigned = await nursing.assign(nurse.id, { primaryService: 'EMERGENCY', reinforcementService: 'INTENSIVE_CARE', reinforcementUntil: until }, as(admin.id));
    assert.deepEqual(assigned.services?.map((item) => item.code), ['EMERGENCY', 'INTENSIVE_CARE']);
    await nursing.assign(colleague.id, { primaryService: 'PEDIATRICS' }, as(admin.id));
    await assert.rejects(() => nursing.assign(head.id, { primaryService: 'HEAD_NURSE' }, as(admin.id)), /service que dirige/);
    await nursing.assign(head.id, { primaryService: 'HEAD_NURSE', supervisedService: 'PEDIATRICS' }, as(admin.id));

    // A triage of level 1 is saved with its alert.
    const triage = await nursing.record({ service: 'EMERGENCY', actCode: 'TRIAGE', patientId: patient.id, values: { level: '1', complaint: 'Détresse respiratoire', spo2: 84 } }, as(nurse.id));
    assert.equal(triage.alert, true);
    assert.equal(triage.patient?.name, `Patient ${suffix}`);
    assert.ok(triage.alertReasons.some((reason) => /Niveau de tri/.test(reason)));
    // Reinforcement in intensive care: allowed while it lasts.
    const balance = await nursing.record({ service: 'INTENSIVE_CARE', actCode: 'FLUID_BALANCE', patientId: patient.id, values: { period: '24', intakeIv: 3000, diuresis: 500 } }, as(nurse.id));
    assert.equal(balance.computed, 2500);
    assert.equal(balance.alert, true);
    // Another service's gesture, an unknown gesture, a patient of another establishment, invalid values: refused.
    await assert.rejects(() => nursing.record({ service: 'PEDIATRICS', actCode: 'DEHYDRATION', patientId: patient.id, values: { state: 'NONE', plan: 'A' } }, as(nurse.id)), ForbiddenException);
    await assert.rejects(() => nursing.record({ service: 'EMERGENCY', actCode: 'APGAR', patientId: patient.id, values: {} }, as(nurse.id)), BadRequestException);
    await assert.rejects(() => nursing.record({ service: 'EMERGENCY', actCode: 'TRIAGE', patientId: foreignPatient.id, values: { level: '3', complaint: 'x' } }, as(nurse.id)), /introuvable/);
    await assert.rejects(() => nursing.record({ service: 'EMERGENCY', actCode: 'TRIAGE', patientId: patient.id, values: { level: '9', complaint: 'x' } }, as(nurse.id)), /Choix invalide/);
    await assert.rejects(() => nursing.record({ service: 'EMERGENCY', actCode: 'TRIAGE', patientId: patient.id, performedAt: new Date(Date.now() + 3_600_000).toISOString(), values: { level: '3', complaint: 'x' } }, as(nurse.id)), /futur/);

    // Reading: each nurse sees the gestures of his or her services.
    assert.equal((await nursing.acts({}, as(nurse.id))).length, 2);
    assert.equal((await nursing.acts({}, as(colleague.id))).length, 0);
    await assert.rejects(() => nursing.acts({ service: 'EMERGENCY' }, as(colleague.id)), ForbiddenException);
    assert.equal((await nursing.acts({ patientId: patient.id }, as(admin.id))).length, 2, 'l’administration lit tout');

    // The workspace shows the services and today's figures.
    const workspace = await nursing.workspace(as(nurse.id));
    assert.deepEqual(workspace.services.map((item) => item.origin), ['PRIMARY', 'REINFORCEMENT']);
    assert.equal(workspace.stats.myActsToday, 2);
    assert.equal(workspace.stats.alertsToday, 2);

    // Patients are found by name, within the establishment only.
    assert.equal((await nursing.patients(suffix, as(nurse.id))).length, 1);

    // A head nurse evaluates the nurses of the service he or she leads, not the others.
    const evaluation = await nursing.record({ service: 'HEAD_NURSE', actCode: 'COMPETENCY_EVALUATION', subjectUserId: colleague.id, values: { competency: 'Réhydratation', level: 'ACQUIRED' } }, as(head.id));
    assert.equal(evaluation.subject?.id, colleague.id);
    await assert.rejects(() => nursing.record({ service: 'HEAD_NURSE', actCode: 'COMPETENCY_EVALUATION', subjectUserId: nurse.id, values: { competency: 'Tri', level: 'ACQUIRED' } }, as(head.id)), /dirige/);
    // The head nurse also reads the gestures of the service he or she leads.
    await nursing.record({ service: 'PEDIATRICS', actCode: 'DEHYDRATION', patientId: patient.id, values: { state: 'SOME', plan: 'B', volume: 400 } }, as(colleague.id));
    assert.equal((await nursing.acts({ service: 'PEDIATRICS' }, as(head.id))).length, 1);

    // An expired reinforcement closes the service again.
    await prisma.nurseAssignment.update({ where: { userId: nurse.id }, data: { reinforcementUntil: new Date(Date.now() - 60_000) } });
    await assert.rejects(() => nursing.record({ service: 'INTENSIVE_CARE', actCode: 'VENTILATION', patientId: patient.id, values: { mode: 'MASK' } }, as(nurse.id)), ForbiddenException);
  } finally {
    for (const clinicId of clinicIds) {
      await prisma.nursingAct.deleteMany({ where: { clinicId } }).catch(() => undefined);
      await prisma.nurseAssignment.deleteMany({ where: { clinicId } }).catch(() => undefined);
      await prisma.patient.deleteMany({ where: { clinicId } }).catch(() => undefined);
      await prisma.user.deleteMany({ where: { clinicId } }).catch(() => undefined);
      await prisma.clinic.delete({ where: { id: clinicId } }).catch(() => undefined);
    }
    await prisma.$disconnect();
  }
});
