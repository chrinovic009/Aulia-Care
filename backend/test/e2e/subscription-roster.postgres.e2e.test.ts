import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { PrismaClient, RoleSlug } from '@prisma/client';
import { chargeInvoiceToSubscription } from '../../src/billing/subscription-coverage';
import { ClinicContextService } from '../../src/core/clinic-context.service';
import { SubscriptionRosterService } from '../../src/subscriptions/roster.service';

const databaseUrl = process.env.TEST_DATABASE_URL;

/** A one-page PDF whose text is laid out as a table (x, y, text). */
function tablePdf(cells: Array<[number, number, string]>) {
  const stream = cells.map(([x, y, text]) => `BT /F1 10 Tf ${x} ${y} Td (${text}) Tj ET`).join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let body = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((object, index) => { offsets.push(body.length); body += `${index + 1} 0 obj\n${object}\nendobj\n`; });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, 'latin1');
}

test('PostgreSQL : la liste du mois montre entrées, sorties et inchangés, et les sortants deviennent particuliers', { skip: !databaseUrl }, async () => {
  if (!databaseUrl) return;
  const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  const context = new ClinicContextService(prisma as never);
  const roster = new SubscriptionRosterService(prisma as never, context);
  const suffix = randomUUID().slice(0, 10);
  let clinicId: string | undefined;
  const user = (role: RoleSlug, name: string) => prisma.user.create({
    data: { clinicId: clinicId as string, primaryRole: role, email: `${name}-${suffix}@e2e.local`, username: `${name}-${suffix}`, displayName: name, firstName: name, lastName: 'E2E', passwordHash: 'x' },
  });
  const as = (id: string) => ({ userId: id });
  try {
    const clinic = await prisma.clinic.create({ data: { name: `Liste ${suffix}`, timezone: 'Africa/Lubumbashi' } });
    clinicId = clinic.id;
    const reception = await user(RoleSlug.RECEPTIONIST, 'reception');
    const nurse = await user(RoleSlug.NURSE, 'infirmier');
    const company = await prisma.subscriptionCompany.create({ data: { clinicId: clinic.id, name: `Entreprise ${suffix}`, coversAllServices: true } });
    const leaving = await prisma.patient.create({ data: { clinicId: clinic.id, firstName: 'Ilunga', lastName: suffix, gender: 'M', dateOfBirth: new Date('1985-01-01') } });
    await prisma.subscriptionEmployee.createMany({
      data: [
        { companyId: company.id, firstName: 'Kabila', lastName: 'Mutombo', policyNumber: 'P-001' },
        { companyId: company.id, firstName: 'Ilunga', lastName: 'Banza', policyNumber: 'P-002', patientId: leaving.id },
        { companyId: company.id, firstName: 'Ngoy', lastName: 'Kasongo', policyNumber: 'P-003', status: 'INACTIVE' },
      ],
    });

    // The PDF table is read row by row.
    const pdf = tablePdf([
      [40, 760, 'Nom'], [160, 760, 'Prenom'], [280, 760, 'N police'],
      [40, 740, 'Mutombo'], [160, 740, 'Kabila'], [280, 740, 'P-001'],
      [40, 720, 'Kasongo'], [160, 720, 'Ngoy'], [280, 720, 'P-003'],
      [40, 700, 'Mbuyi'], [160, 700, 'Sarah'], [280, 700, 'P-004'],
    ]);
    await assert.rejects(() => roster.extract(company.id, { buffer: pdf, mimetype: 'application/pdf' }, as(nurse.id)), ForbiddenException);
    const read = await roster.extract(company.id, { buffer: pdf, mimetype: 'application/pdf', originalname: 'liste.pdf' }, as(reception.id));
    assert.deepEqual(read.employees.map((item) => item.policyNumber), ['P-001', 'P-003', 'P-004']);

    const preview = await roster.preview(company.id, read.employees, as(reception.id));
    assert.deepEqual(preview.added.map((item) => item.policyNumber), ['P-004']);
    assert.deepEqual(preview.returning.map((item) => item.policyNumber), ['P-003']);
    assert.deepEqual(preview.unchanged.map((item) => item.policyNumber), ['P-001']);
    assert.deepEqual(preview.removed.map((item) => item.policyNumber), ['P-002']);
    assert.equal(preview.lastPeriod, null);

    await assert.rejects(() => roster.apply(company.id, [...read.employees, read.employees[0]], '2026-12', as(reception.id)), BadRequestException);
    const applied = await roster.apply(company.id, read.employees, '2026-12', as(reception.id));
    assert.deepEqual(applied, { period: '2026-12', added: 1, returning: 1, unchanged: 1, removed: 1 });
    const employees = await prisma.subscriptionEmployee.findMany({ where: { companyId: company.id }, orderBy: { policyNumber: 'asc' } });
    assert.deepEqual(employees.map((item) => [item.policyNumber, item.status]), [['P-001', 'ACTIVE'], ['P-002', 'INACTIVE'], ['P-003', 'ACTIVE'], ['P-004', 'ACTIVE']]);
    assert.equal((await prisma.subscriptionCompany.findUniqueOrThrow({ where: { id: company.id } })).rosterPeriod, '2026-12');

    // The employee who left is no longer charged to the company: he pays as a private patient.
    const invoice = await prisma.invoice.create({ data: { clinicId: clinic.id, patientId: leaving.id, type: 'SERVICE', status: 'PENDING', totalAmount: 5000, balanceDue: 5000 } });
    await prisma.$transaction((tx) => chargeInvoiceToSubscription(tx as never, leaving.id, clinic.id, invoice.id, 'Consultation', 5000, null));
    assert.equal(await prisma.subscriptionCharge.count({ where: { companyId: company.id } }), 0);
  } finally {
    if (clinicId) {
      await prisma.subscriptionCharge.deleteMany({ where: { company: { clinicId } } }).catch(() => undefined);
      await prisma.subscriptionEmployee.deleteMany({ where: { company: { clinicId } } }).catch(() => undefined);
      await prisma.subscriptionCompany.deleteMany({ where: { clinicId } }).catch(() => undefined);
      await prisma.invoice.deleteMany({ where: { clinicId } }).catch(() => undefined);
      await prisma.auditTrail.deleteMany({ where: { actor: { clinicId } } }).catch(() => undefined);
      await prisma.patient.deleteMany({ where: { clinicId } }).catch(() => undefined);
      await prisma.user.deleteMany({ where: { clinicId } }).catch(() => undefined);
      await prisma.clinic.delete({ where: { id: clinicId } }).catch(() => undefined);
    }
    await prisma.$disconnect();
  }
});
