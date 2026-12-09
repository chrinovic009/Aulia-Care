import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { ConflictException, ForbiddenException } from '@nestjs/common';
import { PrismaClient, RoleSlug } from '@prisma/client';
import { PhysicianAppointmentsService } from '../../src/appointments/physician-appointments.service';
import { ConsultationTariffsService } from '../../src/care-offerings/consultation-tariffs.service';
import { ClinicContextService } from '../../src/core/clinic-context.service';
import { decideAdmissionFiche } from '../../src/patients/admission-fiche';

const databaseUrl = process.env.TEST_DATABASE_URL;
const DAY = 86_400_000;

test('PostgreSQL : la fiche d’un ancien patient suit la règle de l’établissement, et le médecin prend ses rendez-vous', { skip: !databaseUrl }, async () => {
  if (!databaseUrl) return;
  const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  const context = new ClinicContextService(prisma as never);
  const tariffs = new ConsultationTariffsService(prisma as never, context);
  const appointments = new PhysicianAppointmentsService(prisma as never, context);
  const suffix = randomUUID().slice(0, 10);
  let clinicId: string | undefined;
  const user = (role: RoleSlug, name: string) => prisma.user.create({
    data: { clinicId: clinicId as string, primaryRole: role, email: `${name}-${suffix}@e2e.local`, username: `${name}-${suffix}`, displayName: name, firstName: name, lastName: 'E2E', passwordHash: 'x' },
  });
  const as = (id: string) => ({ userId: id });
  try {
    const clinic = await prisma.clinic.create({ data: { name: `Fiche ${suffix}`, timezone: 'Africa/Lubumbashi' } });
    clinicId = clinic.id;
    const admin = await user(RoleSlug.ADMIN, 'admin');
    const physician = await user(RoleSlug.PHYSICIAN, 'medecin');
    const nurse = await user(RoleSlug.NURSE, 'infirmier');
    const patient = await prisma.patient.create({ data: { clinicId: clinic.id, firstName: 'Mwamba', lastName: suffix, gender: 'M', dateOfBirth: new Date('1980-01-01') } });
    const now = new Date();

    // No rule: same price as a new patient.
    assert.equal((await decideAdmissionFiche(prisma as never, clinic.id, patient.id, 10000, now)).amount, 10000);
    const saved = await tariffs.set({ fiche: { validityDays: 30, returningDiscountPercent: 40 } }, as(admin.id));
    assert.deepEqual(saved.fiche, { validityDays: 30, returningDiscountPercent: 40 });
    // Never paid a fiche: new patient price.
    assert.equal((await decideAdmissionFiche(prisma as never, clinic.id, patient.id, 10000, now)).rule, 'STANDARD');
    // Paid 10 days ago: still valid. Paid 300 days ago only: 40 % less.
    const paid = await prisma.invoice.create({ data: { clinicId: clinic.id, patientId: patient.id, type: 'ADMISSION_FEE', status: 'PAID', totalAmount: 10000, balanceDue: 0, issuedAt: new Date(now.getTime() - 10 * DAY) } });
    assert.deepEqual((await decideAdmissionFiche(prisma as never, clinic.id, patient.id, 10000, now)).amount, 0);
    await prisma.invoice.update({ where: { id: paid.id }, data: { issuedAt: new Date(now.getTime() - 300 * DAY) } });
    const discounted = await decideAdmissionFiche(prisma as never, clinic.id, patient.id, 10000, now);
    assert.equal(discounted.amount, 6000);
    assert.equal(discounted.rule, 'RETURNING_DISCOUNT');
    // A free fiche does not extend the validity.
    await prisma.invoice.create({ data: { clinicId: clinic.id, patientId: patient.id, type: 'ADMISSION_FEE', status: 'PAID', totalAmount: 0, balanceDue: 0, issuedAt: new Date(now.getTime() - DAY) } });
    assert.equal((await decideAdmissionFiche(prisma as never, clinic.id, patient.id, 10000, now)).amount, 6000);

    // The physician books an appointment: confirmed, no overlap, visible in the physician's list.
    const at = new Date(now.getTime() + 2 * DAY);
    await assert.rejects(() => appointments.create({ patientId: patient.id, scheduledAt: at.toISOString() }, as(nurse.id)), ForbiddenException);
    const booked = await appointments.create({ patientId: patient.id, scheduledAt: at.toISOString(), durationMinutes: 30, reason: 'Contrôle' }, as(physician.id));
    assert.equal(booked.status, 'CONFIRMED');
    assert.equal(booked.physician?.id, physician.id);
    await assert.rejects(() => appointments.create({ patientId: patient.id, scheduledAt: new Date(at.getTime() + 15 * 60_000).toISOString() }, as(physician.id)), ConflictException);
    assert.equal((await appointments.mine(as(physician.id))).length, 1);
    assert.equal(await prisma.notification.count({ where: { patientId: patient.id, relatedId: booked.id } }), 1);
    assert.equal((await appointments.cancel(booked.id, 'Empêchement', as(physician.id))).status, 'CANCELLED');
  } finally {
    if (clinicId) {
      await prisma.notification.deleteMany({ where: { patient: { clinicId } } }).catch(() => undefined);
      await prisma.appointment.deleteMany({ where: { clinicId } }).catch(() => undefined);
      await prisma.invoice.deleteMany({ where: { clinicId } }).catch(() => undefined);
      await prisma.admissionFichePolicy.deleteMany({ where: { clinicId } }).catch(() => undefined);
      await prisma.patient.deleteMany({ where: { clinicId } }).catch(() => undefined);
      await prisma.user.deleteMany({ where: { clinicId } }).catch(() => undefined);
      await prisma.clinic.delete({ where: { id: clinicId } }).catch(() => undefined);
    }
    await prisma.$disconnect();
  }
});
