import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { ConflictException, ForbiddenException } from '@nestjs/common';
import { PrismaClient, RoleSlug, ServiceCategory } from '@prisma/client';
import { AntenatalService } from '../../src/antenatal/antenatal.service';
import { CareOfferingsService } from '../../src/care-offerings/care-offerings.service';
import { ConsultationTariffsService } from '../../src/care-offerings/consultation-tariffs.service';
import { ClinicContextService } from '../../src/core/clinic-context.service';
import { NursingService } from '../../src/nursing/nursing.service';
import { StaffAvailabilityService } from '../../src/staffing/staff-availability.service';
import { UsersService } from '../../src/users/users.service';
import { putOnDuty, releaseDuty } from './on-duty';

const databaseUrl = process.env.TEST_DATABASE_URL;

test('PostgreSQL : le responsable d’une unité crée ses services, sous-services et prix ; ils se facturent ; la CPN suit le tarif choisi par l’établissement', { skip: !databaseUrl }, async () => {
  if (!databaseUrl) return;
  const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  const context = new ClinicContextService(prisma as never);
  const offerings = new CareOfferingsService(prisma as never, context);
  const tariffs = new ConsultationTariffsService(prisma as never, context);
  const staffing = new StaffAvailabilityService(prisma as never, new UsersService(prisma as never));
  const antenatal = new AntenatalService(prisma as never, context, staffing, new NursingService(prisma as never, context));
  const suffix = randomUUID().slice(0, 10);
  let clinicId: string | undefined;
  const user = (role: RoleSlug, name: string) => prisma.user.create({
    data: { clinicId: clinicId as string, primaryRole: role, email: `${name}-${suffix}@e2e.local`, username: `${name}-${suffix}`, displayName: name, firstName: name, lastName: 'E2E', passwordHash: 'x' },
  });
  const as = (id: string) => ({ userId: id });
  try {
    const clinic = await prisma.clinic.create({ data: { name: `Prestations ${suffix}`, timezone: 'Africa/Lubumbashi' } });
    clinicId = clinic.id;
    const admin = await user(RoleSlug.ADMIN, 'admin');
    const surgeon = await user(RoleSlug.SURGEON, 'chirurgien');
    const physician = await user(RoleSlug.PHYSICIAN, 'medecin');
    const reception = await user(RoleSlug.RECEPTIONIST, 'accueil');
    const nurse = await user(RoleSlug.NURSE, 'sagefemme');
    const department = await prisma.department.create({ data: { clinicId: clinic.id, name: `Chirurgie ${suffix}`, code: `CH-${suffix}`, type: 'SURGERY' } });
    const unit = await prisma.serviceUnit.create({ data: { clinicId: clinic.id, departmentId: department.id, name: 'Chirurgie générale', category: ServiceCategory.OTHER_CLINICAL } });
    const patient = await prisma.patient.create({ data: { clinicId: clinic.id, firstName: 'Kabila', lastName: suffix, gender: 'M', dateOfBirth: new Date('1985-01-01') } });

    // Only the unit's responsable (named by the administration) builds its services.
    await assert.rejects(() => offerings.create(unit.id, { name: 'Chirurgie viscérale et digestive' }, as(surgeon.id)), ForbiddenException);
    await assert.rejects(() => offerings.setResponsables(unit.id, [surgeon.id], as(surgeon.id)), ForbiddenException);
    await offerings.setResponsables(unit.id, [surgeon.id], as(admin.id));
    const mine = await offerings.units(as(surgeon.id));
    assert.deepEqual(mine.units.map((item) => item.name), ['Chirurgie générale']);
    assert.equal(mine.units[0].canManage, true);

    const visceral = await offerings.create(unit.id, { name: 'Chirurgie viscérale et digestive' }, as(surgeon.id));
    assert.equal(visceral.price, null, 'un regroupement reste sans tarif');
    const appendix = await offerings.create(unit.id, { parentId: visceral.id, name: 'Appendicectomie', price: 350000 }, as(surgeon.id));
    await assert.rejects(() => offerings.create(unit.id, { parentId: visceral.id, name: 'appendicectomie', price: 1 }, as(surgeon.id)), ConflictException);
    await assert.rejects(() => offerings.create(unit.id, { name: 'Orthopédie' }, as(physician.id)), ForbiddenException);

    // A new price starts, the previous one ends: the history keeps both.
    await offerings.update(appendix.id, { price: 400000 }, as(surgeon.id));
    const history = await offerings.prices(appendix.id, as(surgeon.id));
    assert.deepEqual(history.map((price) => price.amount), [400000, 350000]);
    assert.ok(history[1].endsAt && !history[0].endsAt);

    const tree = await offerings.tree(unit.id, as(surgeon.id));
    assert.equal(tree.items[0].children[0].path.join(' › '), 'Chirurgie viscérale et digestive › Appendicectomie');
    const catalogue = await offerings.catalogue('append', as(physician.id));
    assert.deepEqual(catalogue.map((item) => [item.label, item.price]), [['Chirurgie viscérale et digestive › Appendicectomie', 400000]]);

    // Billing at today's price; a closed branch can no longer be billed.
    await assert.rejects(() => offerings.invoice({ patientId: patient.id, items: [{ offeringId: appendix.id }] }, as(nurse.id)), ForbiddenException);
    const bill = await offerings.invoice({ patientId: patient.id, items: [{ offeringId: appendix.id, quantity: 1 }], note: 'Bloc du matin' }, as(physician.id));
    assert.equal(bill.total, 400000);
    const invoice = await prisma.invoice.findUniqueOrThrow({ where: { id: bill.invoiceId } });
    assert.equal(invoice.type, 'SURGERY');
    assert.equal(invoice.status, 'PENDING');
    const lines = await prisma.invoiceLine.findMany({ where: { invoiceId: bill.invoiceId } });
    assert.equal(lines[0].careOfferingId, appendix.id);
    await offerings.update(visceral.id, { active: false }, as(surgeon.id));
    assert.equal((await offerings.catalogue('', as(physician.id))).length, 0);
    await assert.rejects(() => offerings.invoice({ patientId: patient.id, items: [{ offeringId: appendix.id }] }, as(physician.id)), /plus active/);

    // Consultation prices: set by the administration only; the CPN may be free or paying.
    await assert.rejects(() => tariffs.set({ general: 10000 }, as(reception.id)), ForbiddenException);
    await tariffs.set({ general: 10000, special: 25000, antenatal: { mode: 'PER_VISIT', amount: 5000 } }, as(admin.id));
    const changed = await tariffs.set({ general: 12000 }, as(admin.id));
    assert.equal(changed.general.price, 12000);
    assert.equal(changed.special.price, 25000);
    const generalService = await prisma.service.findFirstOrThrow({ where: { clinicId: clinic.id, name: 'Consultation générale - Réception' }, include: { tarifs: true } });
    assert.deepEqual(generalService.tarifs.filter((tarif) => tarif.actif).map((tarif) => Number(tarif.prix)), [12000]);

    await prisma.nurseAssignment.create({ data: { clinicId: clinic.id, userId: nurse.id, primaryService: 'MATERNITY' } });
    await putOnDuty(prisma, clinic.id, [nurse.id]);
    const lmp = new Date(Date.now() - 10 * 7 * 86_400_000).toISOString();
    const first = await prisma.patient.create({ data: { clinicId: clinic.id, firstName: 'Mamie', lastName: suffix, gender: 'F', dateOfBirth: new Date('1997-01-01') } });
    const perVisit = await antenatal.open({ patientId: first.id, lastMenstrualPeriod: lmp }, as(reception.id));
    assert.deepEqual(perVisit.visits[0].billing && { amount: perVisit.visits[0].billing.amount, status: perVisit.visits[0].billing.status }, { amount: 5000, status: 'PENDING' });

    await tariffs.set({ antenatal: { mode: 'PER_PREGNANCY', amount: 20000 } }, as(admin.id));
    const second = await prisma.patient.create({ data: { clinicId: clinic.id, firstName: 'Nana', lastName: suffix, gender: 'Femme', dateOfBirth: new Date('1999-01-01') } });
    const packaged = await antenatal.open({ patientId: second.id, lastMenstrualPeriod: lmp }, as(reception.id));
    assert.equal(packaged.packageBilling?.amount, 20000);
    assert.equal(packaged.visits[0].billing, null);
    await prisma.antenatalVisit.update({ where: { id: packaged.waitingVisitId as string }, data: { status: 'DONE', completedAt: new Date() } });
    const again = await antenatal.arrival(packaged.id, as(reception.id));
    assert.equal(again.visits[1].billing, null, 'les visites suivantes sont incluses dans le forfait');

    await tariffs.set({ antenatal: { mode: 'FREE' } }, as(admin.id));
    assert.deepEqual((await antenatal.maternityStaffing(as(reception.id))).pricing, { mode: 'FREE', amount: 0 });
  } finally {
    if (clinicId) {
      const invoices = await prisma.invoice.findMany({ where: { clinicId }, select: { id: true } }).catch(() => []);
      await prisma.invoiceLine.deleteMany({ where: { invoiceId: { in: invoices.map((item) => item.id) } } }).catch(() => undefined);
      await prisma.invoice.deleteMany({ where: { clinicId } }).catch(() => undefined);
      await prisma.antenatalVisit.deleteMany({ where: { clinicId } }).catch(() => undefined);
      await prisma.antenatalCare.deleteMany({ where: { clinicId } }).catch(() => undefined);
      await prisma.antenatalPricing.deleteMany({ where: { clinicId } }).catch(() => undefined);
      await prisma.careOfferingPrice.deleteMany({ where: { clinicId } }).catch(() => undefined);
      await prisma.careOffering.updateMany({ where: { clinicId }, data: { parentId: null } }).catch(() => undefined);
      await prisma.careOffering.deleteMany({ where: { clinicId } }).catch(() => undefined);
      await prisma.serviceUnitResponsable.deleteMany({ where: { clinicId } }).catch(() => undefined);
      await prisma.serviceTarif.deleteMany({ where: { service: { clinicId } } }).catch(() => undefined);
      await prisma.service.deleteMany({ where: { clinicId } }).catch(() => undefined);
      await prisma.serviceUnit.deleteMany({ where: { clinicId } }).catch(() => undefined);
      await prisma.department.deleteMany({ where: { clinicId } }).catch(() => undefined);
      await prisma.nurseAssignment.deleteMany({ where: { clinicId } }).catch(() => undefined);
      await releaseDuty(prisma, clinicId);
      await prisma.patient.deleteMany({ where: { clinicId } }).catch(() => undefined);
      await prisma.user.deleteMany({ where: { clinicId } }).catch(() => undefined);
      await prisma.clinic.delete({ where: { id: clinicId } }).catch(() => undefined);
    }
    await prisma.$disconnect();
  }
});
