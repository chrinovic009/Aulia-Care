import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { PrismaClient, RoleSlug, ServiceCategory } from '@prisma/client';
import { ClinicalDocumentsService } from '../../src/clinical-documents/clinical-documents.service';
import { ClinicContextService } from '../../src/core/clinic-context.service';
import { PatientWorkflowService } from '../../src/core/patient-workflow.service';
import { EarlyWarningService } from '../../src/early-warning/early-warning.service';
import { FiscalService } from '../../src/fiscal/fiscal.service';
import { HospitalizationsService } from '../../src/hospitalizations/hospitalizations.service';
import { InpatientCareService } from '../../src/inpatient-care/inpatient-care.service';
import { OnCallService } from '../../src/on-call/on-call.service';
import { PharmacyFlowsService } from '../../src/pharmacy-flows/pharmacy-flows.service';
import { PharmacyService } from '../../src/pharmacy/pharmacy.service';

const databaseUrl = process.env.TEST_DATABASE_URL;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

test('PostgreSQL : suivi médical d’hospitalisation, NEWS2 et garde, pharmacie de service, retours, pharmacovigilance et facture normalisée', { skip: !databaseUrl }, async () => {
  if (!databaseUrl) return;
  const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  const sent: Array<{ recipientId?: string | null; title: string; message: string; priority?: string }> = [];
  const notifications = { createAndEmit: async (data: { recipientId?: string | null; title: string; message: string; priority?: string }) => { sent.push(data); return data; } };
  const context = new ClinicContextService(prisma as never);
  const onCall = new OnCallService(prisma as never, context);
  const ews = new EarlyWarningService(prisma as never, context, notifications as never, onCall);
  const inpatient = new InpatientCareService(prisma as never, context);
  const stays = new HospitalizationsService(prisma as never, notifications as never, context, {} as never, { release: async () => undefined } as never, new PatientWorkflowService(), undefined, undefined, inpatient);
  const documents = new ClinicalDocumentsService(prisma as never, context);
  const pharmacy = new PharmacyService(prisma as never, context, new PatientWorkflowService());
  const flows = new PharmacyFlowsService(prisma as never, context, pharmacy, notifications as never);
  const fiscal = new FiscalService(prisma as never, context);
  const suffix = randomUUID().slice(0, 10);
  try {
    const clinic = await prisma.clinic.create({ data: { name: `Hôpital ${suffix}`, timezone: 'Africa/Lubumbashi' } });
    const clinicId = clinic.id;
    const user = (role: RoleSlug, name: string) => prisma.user.create({ data: { clinicId, primaryRole: role, email: `${name}-${suffix}@e2e.local`, username: `${name}-${suffix}`, displayName: `Dr ${name}`, firstName: name, lastName: 'E2E', passwordHash: 'x', phone: '+243990000000' } });
    const [physician, onCallPhysician, nurse, pharmacist, admin, cashier, finance] = await Promise.all([
      user(RoleSlug.PHYSICIAN, 'med'), user(RoleSlug.PHYSICIAN, 'garde'), user(RoleSlug.NURSE, 'inf'), user(RoleSlug.PHARMACIST, 'pha'), user(RoleSlug.ADMIN, 'adm'), user(RoleSlug.CASHIER, 'cai'), user(RoleSlug.FINANCE, 'fin'),
    ]);
    const as = (row: { id: string }) => ({ userId: row.id });
    const patient = await prisma.patient.create({ data: { clinicId, firstName: 'Kabila', lastName: suffix, gender: 'M', dateOfBirth: new Date('1960-03-01') } });
    const child = await prisma.patient.create({ data: { clinicId, firstName: 'Petit', lastName: suffix, gender: 'F', dateOfBirth: new Date('2019-05-01') } });
    const department = await prisma.department.create({ data: { clinicId, name: `Médecine ${suffix}`, code: `M-${suffix}`, type: 'MEDICAL' } });
    const unit = await prisma.serviceUnit.create({ data: { clinicId, departmentId: department.id, name: `Médecine interne ${suffix}`, category: ServiceCategory.OTHER_CLINICAL } });
    const stay = await prisma.hospitalization.create({ data: { clinicId, patientId: patient.id, physicianId: physician.id, serviceUnitId: unit.id, admittedAt: new Date(Date.now() - 2 * DAY), admissionReason: 'Pneumopathie' } });

    // ---------- Tableau de garde ----------
    await assert.rejects(() => onCall.createLine({ name: 'Médecine — garde', kind: 'GARDE', roles: ['PHYSICIAN'] }, as(nurse)), ForbiddenException);
    const line = await onCall.createLine({ name: 'Médecine — garde', kind: 'GARDE', roles: ['PHYSICIAN'] }, as(admin));
    await assert.rejects(() => onCall.createLine({ name: 'Médecine — garde', kind: 'GARDE', roles: ['PHYSICIAN'] }, as(admin)), ConflictException);
    const now = new Date();
    await onCall.createShift({ lineId: line.id, userId: onCallPhysician.id, startsAt: new Date(now.getTime() - HOUR).toISOString(), endsAt: new Date(now.getTime() + 11 * HOUR).toISOString() }, as(admin));
    await assert.rejects(() => onCall.createShift({ lineId: line.id, userId: onCallPhysician.id, startsAt: new Date(now.getTime() + 2 * HOUR).toISOString(), endsAt: new Date(now.getTime() + 5 * HOUR).toISOString() }, as(admin)), /déjà de garde/);
    await assert.rejects(() => onCall.createShift({ lineId: line.id, userId: nurse.id, startsAt: new Date(now.getTime() + HOUR).toISOString(), endsAt: new Date(now.getTime() + 5 * HOUR).toISOString() }, as(admin)), /profession/);
    const employee = await prisma.employee.create({ data: { clinicId, userId: physician.id, firstName: 'med', lastName: 'E2E' } });
    await prisma.leaveRequest.create({ data: { employeeId: employee.id, leaveType: 'ANNUAL', startDate: new Date(now.getTime() + 2 * DAY), endDate: new Date(now.getTime() + 4 * DAY), status: 'APPROVED' } });
    await assert.rejects(() => onCall.createShift({ lineId: line.id, userId: physician.id, startsAt: new Date(now.getTime() + 3 * DAY).toISOString(), endsAt: new Date(now.getTime() + 3 * DAY + 12 * HOUR).toISOString() }, as(admin)), /congé/);
    const current = await onCall.now(as(nurse));
    assert.equal(current[0].onCall[0].name, 'Dr garde');
    assert.equal(current[0].onCall[0].phone, '+243990000000');
    const gaps = await onCall.gaps(1, as(nurse));
    assert.equal(gaps[0].gaps.length, 1);

    // ---------- NEWS2 ----------
    const act = await prisma.nursingAct.create({ data: { clinicId, service: 'INTERNAL_MEDICINE', actCode: 'VITALS', patientId: patient.id, authorId: nurse.id, values: { respiratoryRate: 27, spo2: 90, oxygen: true, systolic: 95, heartRate: 118, consciousness: 'A', temperature: 38.6 } } });
    const vitals = ['temperature', 'systolic', 'diastolic', 'heartRate', 'respiratoryRate', 'spo2', 'oxygen', 'pain', 'consciousness'];
    const outcome = await prisma.$transaction((tx) => ews.scoreActInTx(tx, { clinicId, patientId: patient.id, actId: act.id, fieldKeys: vitals, values: act.values as Record<string, unknown>, performedAt: act.performedAt, authorId: nurse.id }));
    assert.ok(outcome?.computed);
    if (!outcome?.computed) return;
    assert.equal(outcome.score, 3 + 3 + 2 + 2 + 2 + 1);
    assert.equal(outcome.risk, 'ELEVE');
    await ews.escalate(outcome.id);
    const alerted = sent.filter((item) => item.title.startsWith('Alerte précoce')).map((item) => item.recipientId).sort();
    assert.deepEqual(alerted, [physician.id, onCallPhysician.id].sort());
    assert.ok(sent.filter((item) => item.title.startsWith('Alerte précoce')).every((item) => item.priority === 'CRITICAL'));
    assert.equal((await prisma.earlyWarningScore.findUniqueOrThrow({ where: { id: outcome.id } })).escalation, 'PREVENU');
    await assert.rejects(() => ews.acknowledge(outcome.id, 'Vu, oxygène augmenté', as(nurse)), ForbiddenException);
    await ews.acknowledge(outcome.id, 'Examiné : antibiothérapie IV, transfert en soins intensifs discuté.', as(physician));
    await assert.rejects(() => ews.acknowledge(outcome.id, 'Deuxième prise en charge', as(physician)), ConflictException);
    const board = await ews.board(as(nurse));
    assert.equal(board.find((row) => row.stayId === stay.id)?.latest?.score, 13);
    const childAct = await prisma.nursingAct.create({ data: { clinicId, service: 'PEDIATRICS', actCode: 'VITALS', patientId: child.id, authorId: nurse.id, values: { respiratoryRate: 40, spo2: 95, systolic: 90 } } });
    const childScore = await prisma.$transaction((tx) => ews.scoreActInTx(tx, { clinicId, patientId: child.id, actId: childAct.id, fieldKeys: vitals, values: childAct.values as Record<string, unknown>, performedAt: childAct.performedAt, authorId: nurse.id }));
    assert.equal(childScore?.computed, false);

    // ---------- Suivi médical et sortie ----------
    await assert.rejects(() => inpatient.write(stay.id, { assessment: 'Stable', plan: 'Idem' }, as(nurse)), ForbiddenException);
    assert.equal((await inpatient.visitsDue(as(physician))).find((row) => row.id === stay.id)?.due, true);
    const note = await inpatient.write(stay.id, { kind: 'VISITE', evolution: 'Fébrile la nuit', assessment: 'Pneumopathie, sepsis débutant', plan: 'Ceftriaxone IV, hémocultures' }, as(physician));
    assert.equal((await inpatient.visitsDue(as(physician))).find((row) => row.id === stay.id)?.due, false);
    await assert.rejects(() => inpatient.write(stay.id, { kind: 'ADDENDUM', assessment: 'Correction', plan: 'Idem', correctsId: note.id }, as(onCallPhysician)), /auteur/);
    await inpatient.write(stay.id, { kind: 'ADDENDUM', assessment: 'Lire : sepsis probable', plan: 'Inchangé', correctsId: note.id }, as(physician));
    await assert.rejects(() => prisma.inpatientProgressNote.update({ where: { id: note.id }, data: { plan: 'réécrit' } }), /ajout seul/);
    assert.equal((await inpatient.notes(stay.id, as(nurse))).every((row) => row.intact), true);

    await assert.rejects(() => stays.update(stay.id, { status: 'DISCHARGED', dischargeReason: 'Guérison' }, physician.id), /Mode de sortie/);
    await assert.rejects(() => stays.update(stay.id, { status: 'DISCHARGED', dischargeReason: 'Guérison', dischargeMode: 'DOMICILE' }, physician.id), /Compte rendu/);
    await documents.create({ kind: 'CR_SORTIE', patientId: patient.id, content: { hospitalizationId: stay.id, diagnosticPrincipal: 'Pneumopathie', resume: 'Évolution favorable sous antibiotiques', traitementSortie: 'Amoxicilline', suivi: 'Contrôle J10' } }, as(physician));
    await assert.rejects(() => stays.update(stay.id, { status: 'DISCHARGED', dischargeReason: 'Guérison', dischargeMode: 'DOMICILE' }, physician.id), /Ordonnance de sortie/);
    await assert.rejects(() => documents.create({ kind: 'ORDONNANCE_SORTIE', patientId: patient.id, content: { hospitalizationId: stay.id, lignes: ' \n ' } }, as(physician)), BadRequestException);
    await documents.create({ kind: 'ORDONNANCE_SORTIE', patientId: patient.id, content: { hospitalizationId: stay.id, lignes: 'Amoxicilline 1 g — 1 cp x 3/j — 7 jours\nParacétamol 500 mg — si douleur' } }, as(physician));
    const readiness = await inpatient.readiness(stay.id, as(physician));
    assert.deepEqual(readiness.modes.find((mode) => mode.mode === 'DOMICILE')?.missing, []);
    assert.ok(readiness.modes.find((mode) => mode.mode === 'CONTRE_AVIS')?.missing.length);

    // ---------- Pharmacie de service ----------
    const medication = await prisma.medication.create({ data: { code: `AMX-${suffix}`, name: `Amoxicilline ${suffix}`, unit: 'gélule', strength: '500 mg' } });
    const lot = await prisma.stockLot.create({ data: { clinicId, medicationId: medication.id, batchNumber: `L-${suffix}`, quantity: 50, expiryDate: new Date(Date.now() + 365 * DAY) } });
    await flows.setDotation({ serviceUnitId: unit.id, medicationId: medication.id, dotation: 30 }, as(pharmacist));
    await assert.rejects(() => flows.requestRequisition({ serviceUnitId: unit.id, lines: [{ medicationId: medication.id, quantity: 20 }] }, as(pharmacist)), ForbiddenException);
    const requisition = await flows.requestRequisition({ serviceUnitId: unit.id, lines: [{ medicationId: medication.id, quantity: 20 }] }, as(nurse));
    await assert.rejects(() => flows.serveRequisition(requisition.id, { lines: [{ lineId: requisition.lines[0].id, served: 15 }] }, as(pharmacist)), /pourquoi/);
    assert.equal((await flows.serveRequisition(requisition.id, { lines: [{ lineId: requisition.lines[0].id, served: 15, refusalReason: 'Stock réservé au bloc' }] }, as(pharmacist))).status, 'PARTIELLE');
    await assert.rejects(() => flows.serveRequisition(requisition.id, {}, as(pharmacist)), ConflictException);
    assert.equal((await prisma.stockLot.findUniqueOrThrow({ where: { id: lot.id } })).quantity, 35);
    await flows.consume({ serviceUnitId: unit.id, medicationId: medication.id, quantity: 5, patientId: patient.id }, as(nurse));
    await assert.rejects(() => flows.consume({ serviceUnitId: unit.id, medicationId: medication.id, quantity: 50 }, as(nurse)), /insuffisante/);
    await flows.receiveRequisition(requisition.id, 'Reçu 15', as(nurse));
    let cabinet = await flows.wardStock(unit.id, as(nurse));
    assert.equal(cabinet[0].usable, 10);
    assert.equal(cabinet[0].toOrder, 20);
    await flows.returnFromWard({ serviceUnitId: unit.id, lines: [{ lotId: lot.id, quantity: 3, condition: 'REINTEGRABLE' }] }, as(pharmacist));
    assert.equal((await prisma.stockLot.findUniqueOrThrow({ where: { id: lot.id } })).quantity, 38);
    cabinet = await flows.wardStock(unit.id, as(nurse));
    assert.equal(cabinet[0].usable, 7);

    // ---------- Retour d’une délivrance payée ----------
    const appointment = await prisma.appointment.create({ data: { clinicId, patientId: patient.id, scheduledAt: new Date() } });
    const consultation = await prisma.consultation.create({ data: { clinicId, patientId: patient.id, appointmentId: appointment.id } });
    const prescription = await prisma.prescription.create({ data: { clinicId, patientId: patient.id, consultationId: consultation.id, prescriberId: physician.id, status: 'DISPENSED', lineItems: { create: [{ medicationId: medication.id, dosage: '500 mg', route: 'ORAL', frequency: 'TID', quantity: 10 }] } } });
    const invoice = await prisma.invoice.create({ data: { clinicId, patientId: patient.id, prescriptionId: prescription.id, type: 'PHARMACY', status: 'PAID', totalAmount: 10_000, balanceDue: 0 } });
    const dispense = await prisma.pharmacyDispense.create({ data: { clinicId, prescriptionId: prescription.id, dispensedById: pharmacist.id, lines: { create: [{ medicationId: medication.id, quantity: 10, unitPrice: 1000, totalPrice: 10_000 }] } } });
    await prisma.$transaction((tx) => pharmacy.consumeMedication(tx, medication.id, 10, clinicId, pharmacist.id, `Prescription:${prescription.id}`, dispense.id));
    assert.equal((await prisma.stockLot.findUniqueOrThrow({ where: { id: lot.id } })).quantity, 28);
    await assert.rejects(() => flows.returnFromDispense({ dispenseId: dispense.id, lines: [{ medicationId: medication.id, quantity: 11, condition: 'REINTEGRABLE' }], refund: true }, as(pharmacist)), /supérieure/);
    const returned = await flows.returnFromDispense({ dispenseId: dispense.id, lines: [{ medicationId: medication.id, quantity: 4, condition: 'REINTEGRABLE' }, { medicationId: medication.id, quantity: 2, condition: 'A_DETRUIRE' }], refund: true, broughtBy: 'Épouse' }, as(pharmacist));
    assert.equal(returned.creditAmount, 4000);
    assert.ok(returned.refundRequestId);
    assert.equal((await prisma.refundRequest.findUniqueOrThrow({ where: { id: returned.refundRequestId! } })).status, 'PENDING_APPROVAL');
    assert.equal((await prisma.stockLot.findUniqueOrThrow({ where: { id: lot.id } })).quantity, 32);
    await assert.rejects(() => flows.returnFromDispense({ dispenseId: dispense.id, lines: [{ medicationId: medication.id, quantity: 5, condition: 'A_DETRUIRE' }] }, as(pharmacist)), /supérieure/);

    // ---------- Pharmacovigilance ----------
    const reaction = await flows.declareReaction({ patientId: patient.id, medicationId: medication.id, reaction: 'Éruption urticarienne diffuse et œdème des lèvres', onsetAt: new Date(Date.now() - HOUR).toISOString(), seriousness: ['HOSPITALISATION'], outcome: 'EN_COURS_GUERISON', actionTaken: 'ARRET', dechallenge: 'OUI' }, as(nurse));
    assert.match(reaction.number, /^PV-\d{4}-00001$/);
    assert.ok(reaction.transmitBy);
    assert.ok(sent.some((item) => item.recipientId === pharmacist.id && item.title.includes(reaction.number)));
    await assert.rejects(() => flows.assessReaction(reaction.id, { causality: 'PROBABLE' }, as(nurse)), ForbiddenException);
    await assert.rejects(() => flows.transmitReaction(reaction.id, 'CNPV-1', as(pharmacist)), /évaluée/);
    const assessed = await flows.assessReaction(reaction.id, { causality: 'PROBABLE', recordAllergy: true, note: 'Chronologie compatible, régression à l’arrêt' }, as(pharmacist));
    assert.ok(assessed.allergyId);
    assert.equal((await prisma.allergy.findUniqueOrThrow({ where: { id: assessed.allergyId! } })).severity, 'SEVERE');
    assert.equal((await flows.transmitReaction(reaction.id, 'CNPV-2026-0042', as(pharmacist))).status, 'TRANSMISE');
    assert.equal((await flows.reactions(as(nurse))).length, 1);

    // ---------- Facture normalisée ----------
    await assert.rejects(() => fiscal.normalize(invoice.id, { buyerType: 'PARTICULIER', defCode: 'DEF-ABCD-1234', defCounters: '1/1 FV', defDateTime: new Date().toISOString() }, as(cashier)), /non activée/);
    await assert.rejects(() => fiscal.updateSettings({ enabled: true, nif: 'A1234567X' }, as(finance)), /DEF/);
    await assert.rejects(() => fiscal.updateSettings({ enabled: true, nif: 'A1234567X', defNim: 'NIM-0001' }, as(cashier)), ForbiddenException);
    await fiscal.updateSettings({ enabled: true, nif: 'A1234567X', defNim: 'NIM-0001' }, as(finance));
    const invoice2 = await prisma.invoice.create({ data: { clinicId, patientId: patient.id, type: 'SERVICE', status: 'PAID', totalAmount: 25_000, balanceDue: 0 } });
    assert.ok((await fiscal.pending(as(cashier))).invoices.some((row) => row.id === invoice2.id));
    assert.match(String((await fiscal.forInvoice(invoice2.id, as(cashier))).mention), /non normalisée/);
    await fiscal.normalize(invoice2.id, { buyerType: 'PARTICULIER', defCode: 'DEF-ABCD-1234', defCounters: '125/130 FV', defDateTime: new Date().toISOString(), qrPayload: 'DGI|NIM-0001|125' }, as(cashier));
    await assert.rejects(() => fiscal.normalize(invoice2.id, { buyerType: 'PARTICULIER', defCode: 'DEF-ABCD-9999', defCounters: '126/131 FV', defDateTime: new Date().toISOString() }, as(cashier)), /déjà normalisée/);
    const printed = await fiscal.forInvoice(invoice2.id, as(cashier));
    assert.equal(printed.mention, 'Facture normalisée');
    assert.equal(printed.normalization?.defNim, 'NIM-0001');
    await assert.rejects(() => prisma.invoice.update({ where: { id: invoice2.id }, data: { status: 'CANCELLED' } }), /normalisée/);
    await assert.rejects(() => prisma.invoice.update({ where: { id: invoice2.id }, data: { totalAmount: 1 } }), /normalisée/);
    await prisma.invoice.update({ where: { id: invoice2.id }, data: { remarks: 'Remis au patient' } });
  } finally {
    await prisma.$disconnect();
  }
});
