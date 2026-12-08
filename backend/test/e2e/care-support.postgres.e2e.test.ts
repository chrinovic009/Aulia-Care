import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { PrismaClient, RoleSlug } from '@prisma/client';
import { ClinicContextService } from '../../src/core/clinic-context.service';
import { ClinicalDocumentsService } from '../../src/clinical-documents/clinical-documents.service';
import { ReceptionDeskService } from '../../src/reception-desk/reception-desk.service';
import { QualityService } from '../../src/quality/quality.service';

const databaseUrl = process.env.TEST_DATABASE_URL;

test('PostgreSQL : documents signés immuables, tickets d’appel atomiques, accompagnants, scores qualité serveur', { skip: !databaseUrl }, async () => {
  if (!databaseUrl) return;
  const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  const context = new ClinicContextService(prisma as never);
  const documents = new ClinicalDocumentsService(prisma as never, context);
  const desk = new ReceptionDeskService(prisma as never, context);
  const quality = new QualityService(prisma as never, context);
  const suffix = randomUUID().slice(0, 10);
  try {
    const clinic = await prisma.clinic.create({ data: { name: `Support ${suffix}`, timezone: 'Africa/Lubumbashi' } });
    const clinicId = clinic.id;
    const user = (role: RoleSlug, name: string) => prisma.user.create({ data: { clinicId, primaryRole: role, email: `${name}-${suffix}@e2e.local`, username: `${name}-${suffix}`, displayName: name, firstName: name, lastName: 'E2E', passwordHash: 'x' } });
    const doctor = await user(RoleSlug.PHYSICIAN, 'med');
    const nurse = await user(RoleSlug.NURSE, 'inf');
    const nurse2 = await user(RoleSlug.NURSE, 'inf2');
    const reception = await user(RoleSlug.RECEPTIONIST, 'acc');
    const patient = await prisma.patient.create({ data: { clinicId, firstName: 'Kabila', lastName: suffix, gender: 'M', dateOfBirth: new Date('1985-01-01') } });

    // Documents
    await assert.rejects(() => documents.create({ kind: 'CERTIFICAT_MEDICAL', patientId: patient.id, content: { constatations: 'x', conclusion: 'y' } }, { userId: nurse.id }), ForbiddenException);
    const certificate = await documents.create({ kind: 'CERTIFICAT_MEDICAL', patientId: patient.id, content: { constatations: 'Plaie suturée', conclusion: 'Apte' } }, { userId: doctor.id });
    assert.match(certificate.number, /^CM-\d{4}-000001$/);
    const second = await documents.create({ kind: 'ARRET_TRAVAIL', patientId: patient.id, content: { du: '2026-12-01', au: '2026-12-03', motif: 'Paludisme' } }, { userId: doctor.id });
    assert.equal((second.content as { jours: number }).jours, 3);
    assert.equal((await documents.get(certificate.id, { userId: doctor.id })).intact, true);
    await assert.rejects(() => prisma.medicalDocument.update({ where: { id: certificate.id }, data: { content: { conclusion: 'Inapte' } } }));
    await documents.cancel(certificate.id, 'Erreur de patient', { userId: doctor.id });
    await assert.rejects(() => documents.cancel(certificate.id, 'encore', { userId: doctor.id }), ConflictException);
    const listed = await documents.list({ patientId: patient.id }, { userId: reception.id });
    assert.deepEqual(listed.find((row) => row.kind === 'ARRET_TRAVAIL')?.content, {});

    // Tickets
    const a = await desk.issue({ service: 'CAISSE' }, { userId: reception.id });
    const b = await desk.issue({ service: 'CAISSE', priority: true }, { userId: reception.id });
    assert.equal(a.label, 'C-001'); assert.equal(b.label, 'C-002');
    const [first, secondCall] = await Promise.all([desk.callNext({ service: 'CAISSE', counter: 'Guichet 1' }, { userId: reception.id }), desk.callNext({ service: 'CAISSE', counter: 'Guichet 2' }, { userId: reception.id })]);
    assert.notEqual(first?.id, secondCall?.id);
    assert.ok([first?.label, secondCall?.label].includes('C-002'));
    assert.equal(await desk.callNext({ service: 'CAISSE', counter: 'Guichet 1' }, { userId: reception.id }), null);
    assert.equal((await desk.display({ userId: reception.id })).called.length, 2);

    // Companions
    await assert.rejects(() => desk.addCompanion({ patientId: patient.id, fullName: 'Mama', relation: 'Mère' }, { userId: reception.id }), BadRequestException);
    await prisma.hospitalization.create({ data: { clinicId, patientId: patient.id, admissionReason: 'Observation' } });
    await desk.addCompanion({ patientId: patient.id, fullName: 'Mama', relation: 'Mère', overnight: true }, { userId: reception.id });
    await assert.rejects(() => desk.addCompanion({ patientId: patient.id, fullName: 'Papa', relation: 'Père', overnight: true }, { userId: reception.id }), ConflictException);
    await desk.addCompanion({ patientId: patient.id, fullName: 'Papa', relation: 'Père' }, { userId: reception.id });
    await assert.rejects(() => desk.addCompanion({ patientId: patient.id, fullName: 'Oncle', relation: 'Oncle' }, { userId: reception.id }), ConflictException);

    // Quality: server-side score, alert, acknowledgement by another person
    const braden = await quality.record({ kind: 'BRADEN', patientId: patient.id, data: { perception: 2, humidite: 2, activite: 1, mobilite: 2, nutrition: 2, friction: 1, score: 23 } }, { userId: nurse.id });
    assert.equal(braden.score, 10); assert.equal(braden.alert, true);
    await assert.rejects(() => quality.acknowledge(braden.id, 'Matelas', { userId: nurse.id }), ForbiddenException);
    await quality.acknowledge(braden.id, 'Matelas à air posé', { userId: nurse2.id });
    await assert.rejects(() => quality.record({ kind: 'LAB_QC', data: {} }, { userId: nurse.id }), ForbiddenException);
    await quality.record({ kind: 'REGIME', patientId: patient.id, data: { regime: 'DIABETIQUE' } }, { userId: doctor.id });
    const diets = await quality.diets({ userId: nurse.id });
    assert.equal((diets[0].diet?.data as { regime: string }).regime, 'DIABETIQUE');
    await quality.record({ kind: 'STERILIZATION', data: { autoclave: 'A1', numeroCycle: '77', sets: ['Boîte césarienne 1'], temperature: 134, dureeMinutes: 18, indicateurChimique: true } }, { userId: nurse.id });
    await quality.record({ kind: 'SURGICAL_COUNT', patientId: patient.id, data: { temps: 'FIN', secondCompteur: 'inf2', sets: ['Boîte césarienne 1'], items: [{ nom: 'Compresses', avant: 10, apres: 10 }] } }, { userId: nurse.id });
    const trace = await quality.traceSet('Boîte césarienne 1', { userId: nurse.id });
    assert.equal(trace.cycles.length, 1); assert.equal(trace.uses.length, 1);
  } finally {
    await prisma.$disconnect();
  }
});
