import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PrismaClient, ServiceCategory } from '@prisma/client';
import { Test } from '@nestjs/testing';
import { ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { AuthService } from '../../src/auth/auth.service';
import { ReferralsService } from '../../src/medical-governance/referrals.service';

const url = process.env.TEST_DATABASE_URL;

test('HTTP E2E avis spécialisés : spécialité, orientation facturée, chirurgien, séjour, annulation et escalade vers la garde', { skip: !url }, async () => {
  const p = new PrismaClient({ datasources: { db: { url } } });
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = mod.createNestApplication();
  app.setGlobalPrefix('api');
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }));
  await app.init();
  const server = app.getHttpServer();
  const suffix = randomUUID();
  const clinic = await p.clinic.create({ data: { name: 'Avis fictifs ' + suffix } });
  const make = (role: any, specialty: string | null) => p.user.create({ data: { clinicId: clinic.id, primaryRole: role, email: randomUUID() + '@test.local', username: randomUUID(), firstName: 'Fictif', lastName: role, displayName: `${role} ${specialty ?? ''}`.trim(), passwordHash: 'fixture-only', specialty } });
  try {
    await p.platformLayerConfiguration.create({ data: { clinicId: clinic.id, enabledLayers: ['CORE'], configuredAt: new Date(), configurationVersion: 1 } });
    const [general, cardio1, cardio2, neuro, surgeon, midwife, nurse] = await Promise.all([
      make('PHYSICIAN', 'Médecine générale'), make('PHYSICIAN', 'Cardiologie'), make('PHYSICIAN', 'Cardiologie'), make('PHYSICIAN', 'Neurologie'),
      make('SURGEON', 'Chirurgie générale'), make('MIDWIFE', null), make('NURSE', null),
    ]);
    const auth = app.get(AuthService);
    const cookie = async (u: any) => ['aulia_access_token=' + (await auth.login(u)).accessToken];
    const [g, c1, c2, n, s, m, nu] = await Promise.all([general, cardio1, cardio2, neuro, surgeon, midwife, nurse].map(cookie));
    const api = '/api/medical-governance/referrals';

    // Specialist fee fixed by the administration.
    const fee = await p.service.create({ data: { clinicId: clinic.id, name: 'Consultation spécialiste - Réception', category: ServiceCategory.CONSULTATION, active: true } });
    await p.serviceTarif.create({ data: { serviceId: fee.id, prix: 15000, actif: true } });

    const patient = await p.patient.create({ data: { clinicId: clinic.id, firstName: 'Patient', lastName: 'Orienté', dateOfBirth: new Date('1980-01-01'), gender: 'OTHER', workflowStatus: 'EN_ATTENTE_MEDECIN' } });
    const source = (await request(server).post('/api/consultations/open-for-patient').set('Cookie', g).send({ patientId: patient.id, chiefComplaint: 'Douleur thoracique' }).expect(201)).body;

    // Who can be asked: the four professions, grouped by specialty; nurses cannot use it.
    const targets = (await request(server).get(`${api}/targets`).set('Cookie', g).expect(200)).body;
    assert.equal(targets.specialties.find((row: any) => row.specialty === 'Cardiologie')?.count, 2);
    assert.ok(targets.clinicians.some((row: any) => row.id === surgeon.id && row.specialty === 'Chirurgie générale'));
    assert.ok(targets.clinicians.some((row: any) => row.id === midwife.id && row.specialty.startsWith('Maïeutique')));
    await request(server).get(api).set('Cookie', nu).expect(403);

    // Exactly one source and one addressee.
    await request(server).post(api).set('Cookie', g).send({ consultationId: source.id, recipientId: cardio1.id, targetSpecialty: 'Cardiologie', question: 'Q', urgency: 'ROUTINE', operationId: randomUUID() }).expect(400);
    await request(server).post(api).set('Cookie', g).send({ question: 'Q', recipientId: cardio1.id, urgency: 'ROUTINE', operationId: randomUUID() }).expect(400);

    // 1. Orientation to the specialty: both cardiologists are notified, the first one takes it.
    const payload = { consultationId: source.id, targetSpecialty: 'cardiologie', kind: 'ORIENTATION', question: 'Douleur thoracique d’effort, ECG douteux', urgency: 'ROUTINE', operationId: randomUUID() };
    const pooled = (await request(server).post(api).set('Cookie', g).send(payload).expect(201)).body;
    assert.equal(pooled.recipientId, null);
    assert.equal(pooled.targetSpecialty, 'Cardiologie');
    assert.equal((await request(server).post(api).set('Cookie', g).send(payload).expect(201)).body.id, pooled.id, 'a retry does not duplicate the request');
    const notified = await p.notification.findMany({ where: { relatedId: pooled.id } });
    assert.deepEqual(new Set(notified.map((row) => row.recipientId)), new Set([cardio1.id, cardio2.id]));
    assert.ok((await request(server).get(api).set('Cookie', c2).expect(200)).body.find((row: any) => row.id === pooled.id)?.canTake);
    assert.equal((await request(server).get(api).set('Cookie', n).expect(200)).body.some((row: any) => row.id === pooled.id), false, 'other specialties do not see it');
    await request(server).get(`${api}/${pooled.id}/source`).set('Cookie', c2).expect(200);
    await request(server).get(`${api}/${pooled.id}/source`).set('Cookie', n).expect(403);
    await request(server).post(`${api}/${pooled.id}/decision`).set('Cookie', n).send({ action: 'ACCEPT', version: pooled.version }).expect(403);
    await request(server).post(`${api}/${pooled.id}/decision`).set('Cookie', g).send({ action: 'ACCEPT', version: pooled.version }).expect(403);
    await request(server).post(`${api}/${pooled.id}/decision`).set('Cookie', c2).send({ action: 'REJECT', version: pooled.version, response: 'Pas moi' }).expect(403);
    const taken = (await request(server).post(`${api}/${pooled.id}/decision`).set('Cookie', c1).send({ action: 'ACCEPT', version: pooled.version }).expect(201)).body;
    assert.equal(taken.recipientId, cardio1.id);
    await request(server).post(`${api}/${pooled.id}/decision`).set('Cookie', c2).send({ action: 'ACCEPT', version: pooled.version }).expect(403);
    // The orientation is billed at the specialist fee and the patient is in the cardiologist's list.
    assert.ok(taken.invoiceId);
    const invoice = await p.invoice.findUniqueOrThrow({ where: { id: taken.invoiceId } });
    assert.equal(invoice.type, 'SERVICE');
    assert.equal(Number(invoice.totalAmount), 15000);
    assert.equal(taken.recipientConsultationId ? true : Boolean((await p.consultationReferral.findUnique({ where: { id: pooled.id } }))?.recipientConsultationId), true);
    const draft = await p.consultation.findFirst({ where: { patientId: patient.id, providerId: cardio1.id, status: 'DRAFT' } });
    assert.ok(draft, 'the specialist has the patient in his own list');
    assert.ok(await p.notification.findFirst({ where: { relatedId: pooled.id, recipientId: general.id } }), 'the sender learns who took it');

    // Cancelling the accepted orientation cancels the unpaid fee.
    const current = await p.consultationReferral.findUniqueOrThrow({ where: { id: pooled.id } });
    await request(server).post(`${api}/${pooled.id}/decision`).set('Cookie', g).send({ action: 'CANCEL', version: current.version }).expect(400);
    await request(server).post(`${api}/${pooled.id}/decision`).set('Cookie', g).send({ action: 'CANCEL', version: current.version, response: 'Patient parti' }).expect(201);
    assert.equal((await p.invoice.findUniqueOrThrow({ where: { id: taken.invoiceId } })).status, 'CANCELLED');

    // 2. Opinion asked to a surgeon from a hospital stay: he signs it on the request.
    const department = await p.department.create({ data: { clinicId: clinic.id, name: `Médecine ${suffix}`, code: `M-${suffix}`, type: 'MEDICAL' } });
    const unit = await p.serviceUnit.create({ data: { clinicId: clinic.id, departmentId: department.id, name: `Médecine ${suffix}`, category: ServiceCategory.OTHER_CLINICAL } });
    const stay = await p.hospitalization.create({ data: { clinicId: clinic.id, patientId: patient.id, physicianId: general.id, serviceUnitId: unit.id, admittedAt: new Date(), admissionReason: 'Douleur abdominale' } });
    await request(server).post(api).set('Cookie', n).send({ hospitalizationId: stay.id, recipientId: surgeon.id, question: 'Abdomen chirurgical ?', urgency: 'URGENT', operationId: randomUUID() }).expect(403);
    await request(server).post(api).set('Cookie', g).send({ hospitalizationId: stay.id, recipientId: surgeon.id, kind: 'ORIENTATION', question: 'Abdomen chirurgical ?', urgency: 'URGENT', operationId: randomUUID() }).expect(400);
    const opinion = (await request(server).post(api).set('Cookie', g).send({ hospitalizationId: stay.id, recipientId: surgeon.id, question: 'Abdomen chirurgical ?', urgency: 'URGENT', operationId: randomUUID() }).expect(201)).body;
    assert.equal(opinion.sourceKind, 'SEJOUR');
    const stayView = (await request(server).get(`${api}/${opinion.id}/source`).set('Cookie', s).expect(200)).body;
    assert.equal(stayView.kind, 'SEJOUR');
    const accepted = (await request(server).post(`${api}/${opinion.id}/decision`).set('Cookie', s).send({ action: 'ACCEPT', version: opinion.version }).expect(201)).body;
    await request(server).post(`${api}/${opinion.id}/open`).set('Cookie', s).send({}).expect(403);
    await request(server).post(`${api}/${opinion.id}/decision`).set('Cookie', s).send({ action: 'COMPLETE', version: accepted.version, response: 'court' }).expect(400);
    const done = (await request(server).post(`${api}/${opinion.id}/decision`).set('Cookie', s).send({ action: 'COMPLETE', version: accepted.version, response: 'Pas d’abdomen chirurgical : surveillance et échographie.' }).expect(201)).body;
    assert.equal(done.status, 'COMPLETED');
    assert.match(done.responseHash, /^[a-f0-9]{64}$/);
    assert.ok(done.responseSignedAt);

    // 3. Midwives receive requests addressed to midwifery.
    const toMidwives = (await request(server).post(api).set('Cookie', g).send({ consultationId: source.id, targetSpecialty: 'Maïeutique (sages-femmes)', question: 'Grossesse ?', urgency: 'ROUTINE', operationId: randomUUID() }).expect(201)).body;
    assert.ok((await request(server).get(api).set('Cookie', m).expect(200)).body.find((row: any) => row.id === toMidwives.id)?.canTake);

    // 4. An urgent request nobody takes is escalated once to the on-call physician.
    const line = await p.onCallLine.create({ data: { clinicId: clinic.id, name: 'Garde ' + suffix, kind: 'GARDE', roles: ['PHYSICIAN'], createdById: general.id } });
    await p.onCallShift.create({ data: { clinicId: clinic.id, lineId: line.id, userId: neuro.id, startsAt: new Date(Date.now() - 3_600_000), endsAt: new Date(Date.now() + 3_600_000), createdById: general.id } });
    const urgent = (await request(server).post(api).set('Cookie', g).send({ consultationId: source.id, targetSpecialty: 'Cardiologie', question: 'Syndrome coronarien ?', urgency: 'URGENT', operationId: randomUUID() }).expect(201)).body;
    await p.consultationReferral.update({ where: { id: urgent.id }, data: { createdAt: new Date(Date.now() - 2 * 3_600_000) } });
    const referrals = app.get(ReferralsService);
    assert.ok((await referrals.escalateOverdue()) >= 1);
    assert.ok((await p.consultationReferral.findUniqueOrThrow({ where: { id: urgent.id } })).escalatedAt);
    assert.ok(await p.notification.findFirst({ where: { relatedId: urgent.id, recipientId: neuro.id, priority: 'HIGH' } }), 'the on-call physician is alerted');
    const before = await p.notification.count({ where: { relatedId: urgent.id } });
    await referrals.escalateOverdue();
    assert.equal(await p.notification.count({ where: { relatedId: urgent.id } }), before, 'escalated only once');
  } finally {
    await app.close();
    await p.notification.deleteMany({ where: { OR: [{ recipient: { clinicId: clinic.id } }] } }).catch(() => undefined);
    await p.consultationReferral.deleteMany({ where: { clinicId: clinic.id } });
    await p.$disconnect();
  }
});
