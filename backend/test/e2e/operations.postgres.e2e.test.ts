import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { PrismaClient, RoleSlug } from '@prisma/client';
import { ClinicContextService } from '../../src/core/clinic-context.service';
import { OperationsService } from '../../src/operations/operations.service';
import { RegistersService } from '../../src/registers/registers.service';
import { InsuranceService } from '../../src/insurance/insurance.service';
import { InteropService } from '../../src/interop/interop.service';

const databaseUrl = process.env.TEST_DATABASE_URL;

test('PostgreSQL : maintenance, banque de sang reliée à la transfusion, ambulance GPS facturée, inventaire, tiers payant, HL7', { skip: !databaseUrl }, async () => {
  if (!databaseUrl) return;
  const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  const context = new ClinicContextService(prisma as never);
  const ops = new OperationsService(prisma as never, context);
  const registers = new RegistersService(prisma as never, context);
  const insurance = new InsuranceService(prisma as never, context);
  const interop = new InteropService(prisma as never, context);
  const suffix = randomUUID().slice(0, 10);
  try {
    const clinic = await prisma.clinic.create({ data: { name: `Ops ${suffix}`, timezone: 'Africa/Lubumbashi' } });
    const clinicId = clinic.id;
    const user = (role: RoleSlug, name: string) => prisma.user.create({ data: { clinicId, primaryRole: role, email: `${name}-${suffix}@e2e.local`, username: `${name}-${suffix}`, displayName: name, firstName: name, lastName: 'E2E', passwordHash: 'x' } });
    const admin = await user(RoleSlug.ADMIN, 'adm'); const nurse = await user(RoleSlug.NURSE, 'inf'); const nurse2 = await user(RoleSlug.NURSE, 'inf2');
    const lab = await user(RoleSlug.LAB_TECHNICIAN, 'lab'); const paramedic = await user(RoleSlug.PARAMEDIC, 'amb'); const pharma = await user(RoleSlug.PHARMACIST, 'ph'); const pharma2 = await user(RoleSlug.PHARMACIST, 'ph2'); const finance = await user(RoleSlug.FINANCE, 'fin');
    const patient = await prisma.patient.create({ data: { clinicId, firstName: 'Tshala', lastName: suffix, gender: 'F', dateOfBirth: new Date('1992-03-03') } });

    // Maintenance
    const monitor = await ops.addEquipment({ name: 'Moniteur multiparamétrique', category: 'BIOMEDICAL', maintenanceIntervalDays: 180 }, { userId: admin.id });
    const ticket = await ops.report(monitor.id, { kind: 'CORRECTIVE', description: 'Écran noir', priority: 'URGENTE' }, { userId: nurse.id });
    assert.equal((await prisma.equipment.findUnique({ where: { id: monitor.id } }))?.status, 'BROKEN');
    await assert.rejects(() => ops.closeTicket(ticket.id, { resolution: 'x' }, { userId: nurse.id }), ForbiddenException);
    await ops.closeTicket(ticket.id, { resolution: 'Carte d’alimentation remplacée', cost: 150000 }, { userId: admin.id });
    assert.equal((await prisma.equipment.findUnique({ where: { id: monitor.id } }))?.status, 'IN_SERVICE');

    // Blood bank ↔ transfusion
    const bag = await ops.receiveBag({ bagNumber: `CNTS-${suffix}`, product: 'CGR', bloodGroup: 'O-', expiresAt: new Date(Date.now() + 20 * 86_400_000).toISOString() }, { userId: lab.id });
    const base = { patientId: patient.id, product: 'CGR', bagNumber: bag.bagNumber, patientGroup: 'A+', bagExpiry: '2099-01-01', crossmatchDone: true, bedsideChecks: ['IDENTITE_PATIENT', 'CONCORDANCE_PRESCRIPTION', 'CONCORDANCE_POCHE', 'CONTROLE_ULTIME_GROUPE', 'INTEGRITE_PEREMPTION', 'CONSTANTES_AVANT'], checkedById: nurse2.id };
    await assert.rejects(() => registers.startTransfusion({ ...base, bagGroup: 'O+' }, { userId: nurse.id }), /ne correspond pas/);
    await registers.startTransfusion({ ...base, bagGroup: 'O-' }, { userId: nurse.id });
    assert.equal((await prisma.bloodBag.findUnique({ where: { id: bag.id } }))?.status, 'TRANSFUSED');

    // Ambulance: GPS track and billing once
    const unit = await prisma.careUnit.create({ data: { clinicId, kind: 'AMBULANCE', code: `AMB-${suffix}`.toUpperCase().slice(0, 32), name: 'SMUR' } });
    const mission = await prisma.careEpisode.create({ data: { clinicId, patientId: patient.id, careUnitId: unit.id, status: 'IN_PROGRESS', createdById: paramedic.id } });
    await ops.addPosition(mission.id, { lat: -11.6609, lng: 27.4794 }, { userId: paramedic.id });
    await prisma.ambulancePosition.updateMany({ where: { episodeId: mission.id }, data: { recordedAt: new Date(Date.now() - 600_000) } });
    await ops.addPosition(mission.id, { lat: -11.6, lng: 27.4794 }, { userId: paramedic.id });
    await assert.rejects(() => ops.billMission(mission.id, {}, { userId: paramedic.id }), BadRequestException);
    await ops.setTariff({ baseFee: 30000, perKm: 1000, includedKm: 2 }, { userId: admin.id });
    const bill = await ops.billMission(mission.id, {}, { userId: paramedic.id });
    assert.equal(bill.gpsKm, 6.8); assert.equal(bill.amount, 34800);
    await assert.rejects(() => ops.billMission(mission.id, {}, { userId: paramedic.id }), ConflictException);

    // Pharmacy inventory, validated by someone else
    const medication = await prisma.medication.create({ data: { code: `INV-${suffix}`, name: `Amoxicilline ${suffix}`, unit: 'boîte' } });
    const lot = await prisma.stockLot.create({ data: { clinicId, medicationId: medication.id, batchNumber: 'L1', quantity: 10, purchasePrice: 2000 } });
    const count = await ops.startInventory('Mensuel', { userId: pharma.id });
    const detail = await ops.inventory(count.id, { userId: pharma.id });
    const line = detail.lines.find((row) => row.lotId === lot.id)!;
    await assert.rejects(() => ops.validateInventory(count.id, { userId: pharma2.id }), BadRequestException);
    await Promise.all(detail.lines.map((row) => ops.countLine(count.id, row.id, row.id === line.id ? 8 : row.expected, { userId: pharma.id })));
    await assert.rejects(() => ops.validateInventory(count.id, { userId: pharma.id }), ForbiddenException);
    assert.equal((await ops.inventory(count.id, { userId: pharma.id })).varianceValue, -4000);
    await ops.validateInventory(count.id, { userId: pharma2.id });
    assert.equal((await prisma.stockLot.findUnique({ where: { id: lot.id } }))?.quantity, 8);

    // Insurance claims: generated from an INSURANCE settlement, partly rejected, the rest paid
    const insurer = await prisma.insurance.create({ data: { name: `Mutuelle ${suffix}` } });
    await prisma.insurancePolicy.create({ data: { insuranceId: insurer.id, patientId: patient.id, policyNumber: `ADH-${suffix}`, effectiveDate: new Date('2026-01-01') } });
    const invoice = await prisma.invoice.create({ data: { clinicId, patientId: patient.id, type: 'SERVICE', status: 'PAID', totalAmount: 80000, balanceDue: 0 } });
    await prisma.payment.create({ data: { clinicId, invoiceId: invoice.id, amount: 80000, method: 'INSURANCE' } });
    assert.equal((await insurance.generate({}, { userId: finance.id })).created, 1);
    assert.equal((await insurance.generate({}, { userId: finance.id })).created, 0);
    const { claims } = await insurance.list({}, { userId: finance.id });
    await insurance.submit([claims[0].id], { userId: finance.id });
    await assert.rejects(() => insurance.decide(claims[0].id, { amountApproved: 60000 }, { userId: finance.id }), BadRequestException);
    await insurance.decide(claims[0].id, { amountApproved: 60000, rejectionReason: 'Plafond annuel atteint' }, { userId: finance.id });
    assert.equal(Number((await prisma.invoice.findUnique({ where: { id: invoice.id } }))?.balanceDue), 20000);
    await insurance.markPaid(claims[0].id, { method: 'BANK_TRANSFER', reference: 'VIR-1' }, { userId: finance.id });
    const bordereau = await insurance.bordereau(insurer.id, new Date().toISOString().slice(0, 7), { userId: finance.id });
    assert.equal(bordereau.count, 1);

    // HL7: results matched by specimen label, left unvalidated
    const labTest = await prisma.labTest.findFirst({ select: { id: true } });
    if (labTest) {
      const request = await prisma.labRequest.create({ data: { clinicId, patientId: patient.id, requestedById: lab.id } });
      await prisma.labRequestItem.create({ data: { labRequestId: request.id, labTestId: labTest.id, status: 'RECEIVED', specimenLabel: `S-${suffix}` } });
      const imported = await interop.importOru(['MSH|^~\\&|BC|LAB|AULIA||20261208||ORU^R01|1|P|2.5', `OBR|1||S-${suffix}|NFS`, 'OBX|1|NM|HGB^Hémoglobine||9.1|g/dL|12-16|L', 'OBR|2||INCONNU|X', 'OBX|1|NM|A^A||1|u||'].join('\r'), { userId: lab.id });
      assert.equal(imported.matched.length, 1); assert.deepEqual(imported.unmatched, ['INCONNU']);
      assert.equal((await prisma.labResult.findFirst({ where: { labRequestId: request.id } }))?.resultStatus, 'PENDING');
    }
  } finally {
    await prisma.$disconnect();
  }
});
