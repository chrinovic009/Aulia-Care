import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { PrismaClient, RoleSlug } from '@prisma/client';
import { AntenatalService } from '../../src/antenatal/antenatal.service';
import { ClinicContextService } from '../../src/core/clinic-context.service';
import { NursingService } from '../../src/nursing/nursing.service';
import { StaffAvailabilityService } from '../../src/staffing/staff-availability.service';
import { UsersService } from '../../src/users/users.service';
import { putOnDuty, releaseDuty } from './on-duty';

const databaseUrl = process.env.TEST_DATABASE_URL;

const noDanger = {
  dangerBleeding: false, dangerHeadache: false, dangerConvulsions: false, dangerFever: false, dangerAbdominalPain: false, dangerBreathing: false,
  dangerFluidLoss: false, dangerSwelling: false, dangerMovements: false, dangerEarlyContractions: false, dangerVomiting: false,
};

test('PostgreSQL : la CPN ouverte à la réception (femmes seulement) va aux infirmiers de la maternité en poste et suit son calendrier', { skip: !databaseUrl }, async () => {
  if (!databaseUrl) return;
  const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  const context = new ClinicContextService(prisma as never);
  const staffing = new StaffAvailabilityService(prisma as never, new UsersService(prisma as never));
  const nursing = new NursingService(prisma as never, context);
  const antenatal = new AntenatalService(prisma as never, context, staffing, nursing);
  const suffix = randomUUID().slice(0, 10);
  let clinicId: string | undefined;
  const user = (role: RoleSlug, name: string) => prisma.user.create({
    data: { clinicId: clinicId as string, primaryRole: role, email: `${name}-${suffix}@e2e.local`, username: `${name}-${suffix}`, displayName: name, firstName: name, lastName: 'E2E', passwordHash: 'x' },
  });
  try {
    const clinic = await prisma.clinic.create({ data: { name: `CPN ${suffix}`, timezone: 'Africa/Lubumbashi' } });
    clinicId = clinic.id;
    const reception = await user(RoleSlug.RECEPTIONIST, 'accueil');
    const midwifeNurse = await user(RoleSlug.NURSE, 'maternite');
    const otherNurse = await user(RoleSlug.NURSE, 'urgences');
    await prisma.nurseAssignment.create({ data: { clinicId: clinic.id, userId: midwifeNurse.id, primaryService: 'MATERNITY' } });
    await prisma.nurseAssignment.create({ data: { clinicId: clinic.id, userId: otherNurse.id, primaryService: 'EMERGENCY' } });
    const woman = await prisma.patient.create({ data: { clinicId: clinic.id, firstName: 'Maman', lastName: suffix, gender: 'Femme', dateOfBirth: new Date('1998-03-01') } });
    const man = await prisma.patient.create({ data: { clinicId: clinic.id, firstName: 'Papa', lastName: suffix, gender: 'M', dateOfBirth: new Date('1990-03-01') } });
    const as = (id: string) => ({ userId: id });
    const lmp = new Date(Date.now() - 10 * 7 * 86_400_000).toISOString();

    // Only women; never sent to an empty maternity.
    await assert.rejects(() => antenatal.open({ patientId: man.id, lastMenstrualPeriod: lmp }, as(reception.id)), /uniquement les femmes/);
    await putOnDuty(prisma, clinic.id, [otherNurse.id]);
    await assert.rejects(() => antenatal.open({ patientId: woman.id, lastMenstrualPeriod: lmp }, as(reception.id)), /Aucun infirmier de la maternité/);
    await putOnDuty(prisma, clinic.id, [midwifeNurse.id]);
    await assert.rejects(() => antenatal.open({ patientId: woman.id, lastMenstrualPeriod: lmp }, as(midwifeNurse.id)), ForbiddenException);

    // Opened at 10 weeks: four contacts, the first one waiting at the maternity.
    const care = await antenatal.open({ patientId: woman.id, lastMenstrualPeriod: lmp, gravida: 2, parity: 1 }, as(reception.id));
    assert.equal(care.weeks, 10);
    assert.deepEqual(care.visits.map((visit) => visit.status), ['WAITING', 'PLANNED', 'PLANNED', 'PLANNED']);
    assert.deepEqual(care.visits.map((visit) => visit.slot?.key), ['T1', 'T2', 'T3', 'T4']);
    assert.ok(care.recommendations.some((item) => item.startsWith('Examens')));
    await assert.rejects(() => antenatal.open({ patientId: woman.id, gestationalWeeks: 12 }, as(reception.id)), ConflictException);

    // The maternity sees her; another service does not.
    assert.equal((await antenatal.queue(as(midwifeNurse.id))).waiting.length, 1);
    await assert.rejects(() => antenatal.queue(as(otherNurse.id)), ForbiddenException);

    // The CPN is recorded only through the visit, and every danger sign must be asked.
    await assert.rejects(() => nursing.record({ service: 'MATERNITY', actCode: 'CPN_VISIT', patientId: woman.id, values: {} }, as(midwifeNurse.id)), /file CPN/);
    const visitId = care.waitingVisitId as string;
    await assert.rejects(() => antenatal.complete(visitId, { systolic: 110, diastolic: 70, weight: 61 }, as(midwifeNurse.id)), BadRequestException);
    await assert.rejects(() => antenatal.complete(visitId, { systolic: 110, diastolic: 70, weight: 61, ...noDanger }, as(otherNurse.id)), ForbiddenException);
    const done = await antenatal.complete(visitId, { systolic: 150, diastolic: 95, weight: 61, ...noDanger, dangerHeadache: true, care: ['ironFolate', 'td', 'tests'] }, as(midwifeNurse.id));
    assert.equal(done.referred, true);
    assert.deepEqual(done.dangerSigns, ['Maux de tête sévères ou vision trouble']);
    assert.equal(done.act.alert, true);
    assert.equal(done.care.visits[0].status, 'DONE');
    await assert.rejects(() => antenatal.complete(visitId, { systolic: 110, diastolic: 70, weight: 61, ...noDanger }, as(midwifeNurse.id)), ConflictException);

    // Next contact: the reception records her arrival; only one visit waits at a time.
    const back = await antenatal.arrival(care.id, as(reception.id));
    assert.equal(back.visits[1].status, 'WAITING');
    assert.ok(!back.recommendations.some((item) => item.includes('Td : première dose')), 'Td 1 déjà donné');
    await assert.rejects(() => antenatal.arrival(care.id, as(reception.id)), ConflictException);
    assert.equal((await antenatal.women(suffix, as(reception.id))).length, 1, 'la recherche ne propose que des femmes');

    // Delivery closes the follow-up.
    const closed = await antenatal.close(care.id, 'DELIVERED', as(midwifeNurse.id));
    assert.equal(closed.status, 'DELIVERED');
    assert.equal((await antenatal.queue(as(midwifeNurse.id))).waiting.length, 0);
  } finally {
    if (clinicId) {
      await prisma.antenatalVisit.deleteMany({ where: { clinicId } }).catch(() => undefined);
      await prisma.antenatalCare.deleteMany({ where: { clinicId } }).catch(() => undefined);
      await prisma.nursingAct.deleteMany({ where: { clinicId } }).catch(() => undefined);
      await prisma.nurseAssignment.deleteMany({ where: { clinicId } }).catch(() => undefined);
      await releaseDuty(prisma, clinicId);
      await prisma.patient.deleteMany({ where: { clinicId } }).catch(() => undefined);
      await prisma.user.deleteMany({ where: { clinicId } }).catch(() => undefined);
      await prisma.clinic.delete({ where: { id: clinicId } }).catch(() => undefined);
    }
    await prisma.$disconnect();
  }
});
