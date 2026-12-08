import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { PrismaClient, RoleSlug } from '@prisma/client';
import { ClinicContextService } from '../../src/core/clinic-context.service';
import { RegistersService } from '../../src/registers/registers.service';

const databaseUrl = process.env.TEST_DATABASE_URL;

test('PostgreSQL : registre des stupéfiants (solde, témoin) et transfusion (compatibilité, contrôles à deux)', { skip: !databaseUrl }, async () => {
  if (!databaseUrl) return;
  const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  const registers = new RegistersService(prisma as never, new ClinicContextService(prisma as never));
  const suffix = randomUUID().slice(0, 10);
  let clinicId: string | undefined;
  try {
    const clinic = await prisma.clinic.create({ data: { name: `Registres ${suffix}`, timezone: 'Africa/Lubumbashi' } });
    clinicId = clinic.id;
    const user = (role: RoleSlug, name: string) => prisma.user.create({ data: { clinicId: clinic.id, primaryRole: role, email: `${name}-${suffix}@e2e.local`, username: `${name}-${suffix}`, displayName: name, firstName: name, lastName: 'E2E', passwordHash: 'x' } });
    const pharmacist = await user(RoleSlug.PHARMACIST, 'pharma');
    const nurse = await user(RoleSlug.NURSE, 'inf1');
    const nurse2 = await user(RoleSlug.NURSE, 'inf2');
    const cashier = await user(RoleSlug.CASHIER, 'caisse');
    const patient = await prisma.patient.create({ data: { clinicId: clinic.id, firstName: 'Kasongo', lastName: suffix, gender: 'F', dateOfBirth: new Date('1980-01-01') } });

    const morphine = await registers.createDrug({ name: 'Morphine', form: '10 mg/ml', unit: 'ampoule', alertBelow: 2 }, { userId: pharmacist.id });
    await assert.rejects(() => registers.movement(morphine.id, { movement: 'RECEPTION', quantity: 10 }, { userId: nurse.id }), ForbiddenException);
    await registers.movement(morphine.id, { movement: 'RECEPTION', quantity: 10, lot: 'L1' }, { userId: pharmacist.id });
    await assert.rejects(() => registers.movement(morphine.id, { movement: 'DISPENSE', quantity: 2, patientId: patient.id, prescriber: 'Dr K' }, { userId: nurse.id }), BadRequestException);
    await assert.rejects(() => registers.movement(morphine.id, { movement: 'DISPENSE', quantity: 2, patientId: patient.id, prescriber: 'Dr K', witnessId: cashier.id }, { userId: nurse.id }), BadRequestException);
    const dispense = await registers.movement(morphine.id, { movement: 'DISPENSE', quantity: 2, patientId: patient.id, prescriber: 'Dr K', witnessId: nurse2.id }, { userId: nurse.id });
    assert.equal(dispense.balanceAfter, 8);
    await assert.rejects(() => registers.movement(morphine.id, { movement: 'DISPENSE', quantity: 9, patientId: patient.id, prescriber: 'Dr K', witnessId: nurse2.id }, { userId: nurse.id }), BadRequestException);
    await assert.rejects(() => registers.countersign(dispense.id, { userId: pharmacist.id }), ForbiddenException);
    await registers.countersign(dispense.id, { userId: nurse2.id });
    const inventory = await registers.movement(morphine.id, { movement: 'INVENTORY', quantity: 7, reason: 'Inventaire mensuel : ampoule cassée', witnessId: nurse.id }, { userId: pharmacist.id });
    assert.equal(inventory.balanceAfter, 7);
    assert.equal((await registers.register(morphine.id, { userId: nurse.id })).movements.length, 3);

    const base = { patientId: patient.id, product: 'CGR', bagGroup: 'A+', patientGroup: 'O+', bagExpiry: '2099-01-01', crossmatchDone: true, bedsideChecks: ['IDENTITE_PATIENT', 'CONCORDANCE_PRESCRIPTION', 'CONCORDANCE_POCHE', 'CONTROLE_ULTIME_GROUPE', 'INTEGRITE_PEREMPTION', 'CONSTANTES_AVANT'], checkedById: nurse2.id };
    await assert.rejects(() => registers.startTransfusion({ ...base, bagNumber: `P-${suffix}` }, { userId: nurse.id }), /incompatible/);
    await assert.rejects(() => registers.startTransfusion({ ...base, bagGroup: 'O-', bagNumber: `P-${suffix}`, bedsideChecks: ['IDENTITE_PATIENT'] }, { userId: nurse.id }), /manquants/);
    await assert.rejects(() => registers.startTransfusion({ ...base, bagGroup: 'O-', bagNumber: `P-${suffix}`, bagExpiry: '2020-01-01' }, { userId: nurse.id }), /périmée/);
    const transfusion = await registers.startTransfusion({ ...base, bagGroup: 'O-', bagNumber: `P-${suffix}` }, { userId: nurse.id });
    await registers.confirmCheck(transfusion.id, { userId: nurse2.id });
    await assert.rejects(() => registers.endTransfusion(transfusion.id, { reaction: 'FRISSONS_FIEVRE' }, { userId: nurse.id }), BadRequestException);
    const ended = await registers.endTransfusion(transfusion.id, { reaction: 'FRISSONS_FIEVRE', reactionDetails: 'Frissons à 30 min, 38,6 °C', volumeMl: 150 }, { userId: nurse.id });
    assert.equal(ended.status, 'REACTION');
  } finally {
    if (clinicId) {
      await prisma.controlledDrugMovement.deleteMany({ where: { clinicId } }).catch(() => undefined);
      await prisma.controlledDrug.deleteMany({ where: { clinicId } }).catch(() => undefined);
      await prisma.transfusion.deleteMany({ where: { clinicId } }).catch(() => undefined);
    }
    await prisma.$disconnect();
  }
});
