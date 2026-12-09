import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { ConflictException, ForbiddenException } from '@nestjs/common';
import { PrismaClient, RoleSlug, ServiceCategory } from '@prisma/client';
import { CareRoundsService } from '../../src/care-rounds/care-rounds.service';
import { ClinicContextService } from '../../src/core/clinic-context.service';
import { StayBillingService } from '../../src/hospitalizations/stay-billing.service';
import { NursingService } from '../../src/nursing/nursing.service';

const databaseUrl = process.env.TEST_DATABASE_URL;
const DAY = 86_400_000;

test('PostgreSQL : le séjour est facturé par nuit (hebdomadaire puis solde) et les tournées programmées s’attestent', { skip: !databaseUrl }, async () => {
  if (!databaseUrl) return;
  const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  const context = new ClinicContextService(prisma as never);
  const billing = new StayBillingService(prisma as never, context);
  const rounds = new CareRoundsService(prisma as never, context);
  const nursing = new NursingService(prisma as never, context, rounds);
  const suffix = randomUUID().slice(0, 10);
  let clinicId: string | undefined;
  const user = (role: RoleSlug, name: string) => prisma.user.create({
    data: { clinicId: clinicId as string, primaryRole: role, email: `${name}-${suffix}@e2e.local`, username: `${name}-${suffix}`, displayName: name, firstName: name, lastName: 'E2E', passwordHash: 'x' },
  });
  const as = (id: string) => ({ userId: id });
  try {
    const clinic = await prisma.clinic.create({ data: { name: `Séjour ${suffix}`, timezone: 'Africa/Lubumbashi' } });
    clinicId = clinic.id;
    const physician = await user(RoleSlug.PHYSICIAN, 'medecin');
    const nurse = await user(RoleSlug.NURSE, 'infirmier');
    const outsider = await user(RoleSlug.NURSE, 'autre');
    await prisma.nurseAssignment.create({ data: { clinicId: clinic.id, userId: nurse.id, primaryService: 'EMERGENCY', reinforcementService: 'MATERNITY', reinforcementUntil: new Date(Date.now() + 30 * DAY) } });
    const patient = await prisma.patient.create({ data: { clinicId: clinic.id, firstName: 'Ilunga', lastName: suffix, gender: 'F', dateOfBirth: new Date('1990-01-01') } });
    const department = await prisma.department.create({ data: { clinicId: clinic.id, name: `Médecine ${suffix}`, code: `M-${suffix}`, type: 'MEDICAL' } });
    const unit = await prisma.serviceUnit.create({ data: { clinicId: clinic.id, departmentId: department.id, name: `Hospitalisation ${suffix}`, category: ServiceCategory.OTHER_CLINICAL } });
    const room = await prisma.room.create({ data: { number: `H-${suffix}`, name: 'Salle commune', kind: 'HOSPITALIZATION', serviceUnitId: unit.id, building: 'A', floor: '1', dailyRate: 20000 } });
    const now = new Date();
    const stay = await prisma.hospitalization.create({ data: { clinicId: clinic.id, patientId: patient.id, physicianId: physician.id, admittedAt: new Date(now.getTime() - 9 * DAY), admissionReason: 'Paludisme grave' } });
    await prisma.bed.create({ data: { roomId: room.id, code: 'A', status: 'OCCUPIED', hospitalizationId: stay.id } });

    // Weekly: the 9 nights already spent go to the cashier, once.
    assert.equal(await billing.billWeeklyInterims(now), 1);
    assert.equal(await billing.billWeeklyInterims(now), 0);
    const interim = await prisma.hospitalizationCharge.findFirstOrThrow({ where: { hospitalizationId: stay.id } });
    assert.equal(interim.nights, 9);
    assert.equal(Number(interim.amount), 180000);
    assert.equal((await prisma.invoice.findUniqueOrThrow({ where: { id: interim.invoiceId } })).status, 'PENDING');
    // Discharge two days later: the balance.
    const balance = await prisma.$transaction((tx) => billing.billInTx(tx, stay.id, new Date(now.getTime() + 2 * DAY), 'FINAL', physician.id));
    assert.equal(balance?.nights, 2);
    const summary = await billing.summary(stay.id, as(physician.id));
    assert.equal(summary.billedNights, 11);
    assert.equal(summary.dailyRate, 20000);

    // Care plan: vital signs every 4 h, attested by the nurse of the stay only.
    await assert.rejects(() => rounds.createForStay(stay.id, { title: 'Constantes', intervalMinutes: 240 }, as(nurse.id)), ForbiddenException);
    const vitals = await rounds.createForStay(stay.id, { title: 'Constantes', intervalMinutes: 240, startsAt: new Date(now.getTime() - 30 * 60_000).toISOString() }, as(physician.id));
    await prisma.hospitalizationNurseAssignment.create({ data: { hospitalizationId: stay.id, nurseId: nurse.id, coverage: 'DAY' } });
    await assert.rejects(() => rounds.record(vitals.id, { dueAt: vitals.startsAt.toISOString(), status: 'DONE' }, as(outsider.id)), ForbiddenException);
    await rounds.record(vitals.id, { dueAt: vitals.startsAt.toISOString(), status: 'DONE', note: 'TA 12/8' }, as(nurse.id));
    await assert.rejects(() => rounds.record(vitals.id, { dueAt: vitals.startsAt.toISOString(), status: 'DONE' }, as(nurse.id)), ConflictException);
    await assert.rejects(() => rounds.record(vitals.id, { dueAt: new Date(vitals.startsAt.getTime() + 8 * 3_600_000).toISOString(), status: 'DONE' }, as(nurse.id)), /pas encore due/);
    const plan = await rounds.stayPlan(stay.id, as(physician.id));
    assert.equal(plan[0].records[0].status, 'DONE');

    // Emergency: the triage schedules the reassessment by level.
    await nursing.record({ service: 'EMERGENCY', actCode: 'TRIAGE', patientId: patient.id, values: { level: '2', complaint: 'Douleur thoracique' } }, as(nurse.id));
    const reassessment = await prisma.careSchedule.findFirstOrThrow({ where: { patientId: patient.id, actCode: 'TRIAGE', stoppedAt: null } });
    assert.equal(reassessment.intervalMinutes, 15);

    // Maternity: a labour watch every 30 min, attested by the gesture, ended by the delivery.
    const watch = await rounds.startWatch({ patientId: patient.id, service: 'MATERNITY', actCode: 'LABOR_WATCH', intervalMinutes: 30 }, as(nurse.id));
    await prisma.careSchedule.update({ where: { id: watch.id }, data: { startsAt: new Date(Date.now() - 60_000) } });
    await nursing.record({ service: 'MATERNITY', actCode: 'LABOR_WATCH', patientId: patient.id, values: { dilatation: 6, fetalHeart: 140 } }, as(nurse.id));
    assert.equal(await prisma.careRoundRecord.count({ where: { scheduleId: watch.id, status: 'DONE' } }), 1);
    const mine = await rounds.myServiceRounds(as(nurse.id));
    assert.ok(mine.some((round) => round.scheduleId === watch.id && round.status === 'COMPLETED'));
    await nursing.record({ service: 'MATERNITY', actCode: 'POSTPARTUM', patientId: patient.id, values: { uterus: 'FIRM', bleeding: 'NORMAL' } }, as(nurse.id));
    assert.ok((await prisma.careSchedule.findUniqueOrThrow({ where: { id: watch.id } })).stoppedAt, 'la surveillance du travail s’arrête après l’accouchement');
  } finally {
    if (clinicId) {
      await prisma.careRoundRecord.deleteMany({ where: { clinicId } }).catch(() => undefined);
      await prisma.careSchedule.deleteMany({ where: { clinicId } }).catch(() => undefined);
      await prisma.nursingAct.deleteMany({ where: { clinicId } }).catch(() => undefined);
      const invoices = await prisma.invoice.findMany({ where: { clinicId }, select: { id: true } }).catch(() => []);
      await prisma.hospitalizationCharge.deleteMany({ where: { clinicId } }).catch(() => undefined);
      await prisma.invoiceLine.deleteMany({ where: { invoiceId: { in: invoices.map((item) => item.id) } } }).catch(() => undefined);
      await prisma.invoice.deleteMany({ where: { clinicId } }).catch(() => undefined);
      await prisma.hospitalizationNurseAssignment.deleteMany({ where: { hospitalization: { clinicId } } }).catch(() => undefined);
      await prisma.bed.deleteMany({ where: { room: { serviceUnit: { clinicId } } } }).catch(() => undefined);
      await prisma.hospitalization.deleteMany({ where: { clinicId } }).catch(() => undefined);
      await prisma.room.deleteMany({ where: { serviceUnit: { clinicId } } }).catch(() => undefined);
      await prisma.serviceUnit.deleteMany({ where: { clinicId } }).catch(() => undefined);
      await prisma.department.deleteMany({ where: { clinicId } }).catch(() => undefined);
      await prisma.nurseAssignment.deleteMany({ where: { clinicId } }).catch(() => undefined);
      await prisma.patient.deleteMany({ where: { clinicId } }).catch(() => undefined);
      await prisma.user.deleteMany({ where: { clinicId } }).catch(() => undefined);
      await prisma.clinic.delete({ where: { id: clinicId } }).catch(() => undefined);
    }
    await prisma.$disconnect();
  }
});
