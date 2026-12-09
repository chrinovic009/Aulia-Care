import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { PrismaClient, RoleSlug } from '@prisma/client';
import { ClinicContextService } from '../../src/core/clinic-context.service';
import { PatientSafetyService } from '../../src/patient-safety/patient-safety.service';

const databaseUrl = process.env.TEST_DATABASE_URL;

test('PostgreSQL : événements indésirables anonymes, analyse et actions avant clôture ; plaintes ; satisfaction et NPS', { skip: !databaseUrl }, async () => {
  if (!databaseUrl) return;
  const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  const safety = new PatientSafetyService(prisma as never, new ClinicContextService(prisma as never));
  const suffix = randomUUID().slice(0, 10);
  try {
    const clinic = await prisma.clinic.create({ data: { name: `Securite ${suffix}`, timezone: 'Africa/Lubumbashi' } });
    const clinicId = clinic.id;
    const user = (role: RoleSlug, name: string) => prisma.user.create({ data: { clinicId, primaryRole: role, email: `${name}-${suffix}@e2e.local`, username: `${name}-${suffix}`, displayName: name, firstName: name, lastName: 'E2E', passwordHash: 'x' } });
    const nurse = await user(RoleSlug.NURSE, 'inf'); const other = await user(RoleSlug.NURSE, 'inf2'); const director = await user(RoleSlug.MEDICAL_DIRECTOR, 'md'); const reception = await user(RoleSlug.RECEPTIONIST, 'acc');
    const patient = await prisma.patient.create({ data: { clinicId, firstName: 'Mukendi', lastName: suffix, gender: 'M', dateOfBirth: new Date('1950-01-01') } });

    const anonymous = await safety.declare({ type: 'ERREUR_MEDICAMENTEUSE', severity: 2, description: 'Dose du soir donnée deux fois par erreur de relève.', anonymous: true }, { userId: nurse.id });
    const fall = await safety.declare({ type: 'CHUTE', severity: 4, patientId: patient.id, location: 'Médecine interne, chambre 3', description: 'Chute nocturne en se levant seul, fracture du col fémoral suspectée.' }, { userId: nurse.id });
    assert.equal(fall.serious, true);
    assert.equal((await prisma.adverseEvent.findUnique({ where: { id: anonymous.id } }))?.reportedById, null);
    assert.equal((await safety.events({}, { userId: nurse.id })).length, 1);
    assert.equal((await safety.events({}, { userId: other.id })).length, 0);
    assert.equal((await safety.events({}, { userId: director.id })).length, 2);

    await assert.rejects(() => safety.close(fall.id, 'clos', { userId: director.id }), BadRequestException);
    await assert.rejects(() => safety.analyse(fall.id, { rootCauses: 'x' }, { userId: nurse.id }), ForbiddenException);
    await assert.rejects(() => safety.addAction(fall.id, { description: 'Barrières', owner: 'Major', dueAt: '2027-01-15' }, { userId: director.id }), BadRequestException);
    await safety.analyse(fall.id, { rootCauses: 'Sonnette hors de portée, barrières non levées, sédatif du soir.', analysisMethod: 'ALARM' }, { userId: director.id });
    const action = await safety.addAction(fall.id, { description: 'Évaluation Morse à l’admission et barrières systématiques', owner: 'Infirmier major', dueAt: '2027-01-15' }, { userId: director.id });
    await assert.rejects(() => safety.close(fall.id, 'clos', { userId: director.id }), /actions correctives/);
    await safety.completeAction(action.id, 'Note de service n°12 et formation du 10/12', { userId: director.id });
    assert.equal((await safety.close(fall.id, 'Actions réalisées, à réévaluer dans 3 mois.', { userId: director.id })).status, 'CLOS');

    const complaint = await safety.receiveComplaint({ complainantName: 'Mme Mukendi', relation: 'Épouse', channel: 'ORALE', category: 'ATTENTE', patientId: patient.id, description: 'Trois heures d’attente aux urgences sans information.' }, { userId: reception.id });
    assert.match(complaint.number, /^PL-\d{4}-00001$/);
    await safety.answerComplaint(complaint.id, { response: 'Excuses présentées, affichage des délais aux urgences.', outcome: 'FONDEE', createEvent: true }, { userId: director.id });
    assert.ok((await prisma.patientComplaint.findUnique({ where: { id: complaint.id } }))?.linkedEventId);

    await assert.rejects(() => safety.survey({ answers: { accueil: 7 }, recommendation: 9 }, { userId: reception.id }), BadRequestException);
    await safety.survey({ context: 'CONSULTATION', answers: { accueil: 5, attente: 2 }, recommendation: 10 }, { userId: reception.id });
    await safety.survey({ context: 'CONSULTATION', answers: { accueil: 3 }, recommendation: 4 }, { userId: reception.id });
    const dashboard = await safety.dashboard(90, { userId: director.id });
    assert.equal(dashboard.satisfaction.nps, 0);
    assert.equal(dashboard.satisfaction.averages.accueil, 4);
    assert.equal(dashboard.events.serious, 1);
    assert.equal(dashboard.complaints.answeredInTime, 1);
  } finally {
    await prisma.$disconnect();
  }
});
