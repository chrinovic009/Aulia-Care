import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { BadRequestException, ConflictException, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { PrismaClient, RoleSlug } from '@prisma/client';
import { ConsoleAccessService } from '../../src/platform/console/console-access.service';
import { ConsoleCommerceService } from '../../src/platform/console/console-commerce.service';
import { ConsoleInsightService } from '../../src/platform/console/console-insight.service';
import { ConsoleOperationsService } from '../../src/platform/console/console-operations.service';
import { ConsoleOrganisationService } from '../../src/platform/console/console-organisation.service';
import { ConsoleTrustService } from '../../src/platform/console/console-trust.service';

const databaseUrl = process.env.TEST_DATABASE_URL;

test('PostgreSQL : console plateforme — groupes, DG, licences, facturation, installations, versions, sécurité, ANIMA', { skip: !databaseUrl }, async () => {
  if (!databaseUrl) return;
  const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  const db = prisma as never;
  const access = new ConsoleAccessService(db);
  const organisation = new ConsoleOrganisationService(db, access);
  const commerce = new ConsoleCommerceService(db, access);
  const operations = new ConsoleOperationsService(db, access);
  const trust = new ConsoleTrustService(db, access);
  const insight = new ConsoleInsightService(db, access, commerce, trust);
  const suffix = randomUUID().slice(0, 10);
  try {
    const [hospital, clinic, other] = await Promise.all(['Hôpital', 'Clinique', 'Centre'].map((name) => prisma.clinic.create({ data: { name: `${name} ${suffix}`, timezone: 'Africa/Lubumbashi' } })));
    const dev = await prisma.user.create({ data: { primaryRole: RoleSlug.DEV, email: `dev-${suffix}@e2e.local`, username: `dev-${suffix}`, displayName: 'Dev', firstName: 'Dev', lastName: 'E2E', passwordHash: 'x' } });
    const dg = await prisma.user.create({ data: { primaryRole: RoleSlug.SUPER_ADMIN, clinicId: hospital.id, email: `dg-${suffix}@e2e.local`, username: `dg-${suffix}`, displayName: 'DG', firstName: 'D', lastName: 'G', passwordHash: 'x' } });
    const nurse = await prisma.user.create({ data: { primaryRole: RoleSlug.NURSE, clinicId: hospital.id, email: `n-${suffix}@e2e.local`, username: `n-${suffix}`, displayName: 'N', firstName: 'N', lastName: 'N', passwordHash: 'x' } });

    // Console reserved to the DEV owner.
    await assert.rejects(() => insight.overview(dg.id), ForbiddenException);

    // Group: organisational only, an establishment belongs to one group.
    const group = await organisation.createGroup(dev.id, { name: `Groupe ${suffix}`, headquartersClinicId: hospital.id });
    await organisation.addMember(dev.id, group.id, { clinicId: hospital.id, role: 'CENTRAL_HOSPITAL' });
    await organisation.addMember(dev.id, group.id, { clinicId: clinic.id, role: 'CLINIC' });
    const otherGroup = await organisation.createGroup(dev.id, { name: `Autre ${suffix}` });
    await assert.rejects(() => organisation.addMember(dev.id, otherGroup.id, { clinicId: clinic.id }), ConflictException);

    // General manager: per establishment and per function; a fourth establishment stays out of scope.
    await assert.rejects(() => organisation.assignDirector(dev.id, { userId: nurse.id, clinicId: hospital.id, functions: ['DIRECTION'] }), BadRequestException);
    await assert.rejects(() => organisation.assignDirector(dev.id, { userId: dg.id, clinicId: hospital.id, functions: [] }), BadRequestException);
    await organisation.assignDirector(dev.id, { userId: dg.id, clinicId: hospital.id, functions: ['DIRECTION', 'FINANCE'], isMain: true });
    const second = await organisation.assignDirector(dev.id, { userId: dg.id, clinicId: clinic.id, functions: ['FINANCE'] });
    assert.deepEqual((await organisation.directorScope(dg.id)).sort(), [hospital.id, clinic.id].sort());
    assert.ok(!(await organisation.directorScope(dg.id)).includes(other.id));
    await organisation.revokeDirector(dev.id, second.id);
    assert.deepEqual(await organisation.directorScope(dg.id), [hospital.id]);

    // Offer, licence and invoice are distinct: the licence issues an invoice, payments settle it.
    const plan = await commerce.savePlan(dev.id, { code: `CORE_${suffix}`, name: 'Core', price: 1200, currency: 'USD', periodMonths: 12, trialDays: 30, graceDays: 10, layers: ['CORE'], modules: [] });
    await assert.rejects(() => commerce.savePlan(dev.id, { code: `BAD_${suffix}`, name: 'Sans core', price: 10, layers: ['DIAGNOSTIC'] }), BadRequestException);
    const licence = await commerce.assignLicence(dev.id, { clinicId: hospital.id, planId: plan.id });
    const trial = await commerce.assignLicence(dev.id, { clinicId: clinic.id, planId: plan.id, trial: true });
    assert.equal(trial.status, 'TRIAL');
    const invoice = (await commerce.invoices(dev.id)).find((row) => row.licenceId === licence.id);
    assert.ok(invoice);
    assert.equal(invoice.amount, 1200);
    assert.equal((await commerce.invoices(dev.id)).filter((row) => row.clinicId === clinic.id).length, 0);
    await commerce.recordPayment(dev.id, invoice.id, { amount: 500, method: 'BANK_TRANSFER' });
    await assert.rejects(() => commerce.recordPayment(dev.id, invoice.id, { amount: 800, method: 'CASH' }), BadRequestException);
    await assert.rejects(() => commerce.recordPayment(dev.id, invoice.id, { kind: 'REFUND', amount: 600, method: 'CASH' }), BadRequestException);
    await commerce.recordPayment(dev.id, invoice.id, { kind: 'REFUND', amount: 100, method: 'CASH' });
    const settled = (await commerce.invoices(dev.id)).find((row) => row.id === invoice.id)!;
    assert.equal(settled.paid, 400);
    assert.equal(settled.status, 'PARTIAL');
    await assert.rejects(() => commerce.cancelInvoice(dev.id, invoice.id, 'erreur'), BadRequestException);
    const finance = await commerce.financeSummary(dev.id);
    assert.ok(finance.receivables.some((row) => row.clinicId === hospital.id && row.remaining === 800));
    // Licence suspension is recorded; it never cuts the establishment's access by itself.
    await commerce.setLicenceStatus(dev.id, licence.id, { status: 'SUSPENDED', reason: 'Impayé contractuel' });
    assert.equal((await prisma.clinic.findUniqueOrThrow({ where: { id: hospital.id } })).status, hospital.status);

    // Installation: key shown once, heartbeat authenticated by it, technical metrics only.
    const { installation, installationKey } = await operations.registerInstallation(dev.id, { clinicId: hospital.id, name: 'Serveur principal' });
    assert.equal((await prisma.platformInstallation.findUniqueOrThrow({ where: { id: installation.id } })).keyHash.includes(installationKey), false);
    await assert.rejects(() => operations.heartbeat('aul_inst_wrong', {}), UnauthorizedException);
    await operations.heartbeat(installationKey, { version: '1.0.0', diskPercent: 95, lastBackupAt: new Date().toISOString(), lastBackupOk: true });
    assert.equal((await operations.installations(dev.id)).find((row) => row.id === installation.id)?.health, 'ONLINE');

    // Release: progressive rollout, the installation reports the new version, then rollback to stable.
    const stable = await operations.createRelease(dev.id, { version: `1.0.0-s${suffix.replace(/[^a-z0-9]/gi, '')}` });
    await operations.rollout(dev.id, stable.id, { percent: 100 });
    const next = await operations.createRelease(dev.id, { version: '9.9.9-e2e' + suffix.replace(/[^a-z0-9]/gi, '').slice(0, 4) });
    await operations.rollout(dev.id, next.id, { percent: 0, clinicIds: [hospital.id] });
    const target = await operations.heartbeat(installationKey, { version: '1.0.0' });
    assert.equal(target.targetVersion, next.version);
    const rolled = await operations.rollback(dev.id, next.id, 'Erreurs après déploiement');
    assert.equal(rolled.affected, 1);

    // Security: isolation is checked against PostgreSQL; exceptional access needs the establishment's decision.
    const isolation = await trust.isolationCheck(dev.id);
    assert.equal(isolation.ok, true);
    const request = await trust.requestMedicalAccess(dev.id, { clinicId: hospital.id, reason: 'Diagnostic d’une anomalie technique signalée', scope: 'TECHNICAL_DIAGNOSIS' });
    await assert.rejects(() => trust.decideMedicalAccess(nurse.id, request.id, { approve: true }), ForbiddenException);
    const decided = await trust.decideMedicalAccess(dg.id, request.id, { approve: true });
    assert.equal(decided.status, 'APPROVED');
    assert.ok(decided.expiresAt && decided.expiresAt.getTime() > Date.now());

    // Support ticket with history.
    const ticket = await trust.createTicket(dev.id, { clinicId: hospital.id, subject: 'Imprimante', description: 'Bloquée', priority: 'HIGH' });
    await trust.updateTicket(dev.id, ticket.id, { status: 'RESOLVED', note: 'Pilote réinstallé' });
    assert.ok((await trust.tickets(dev.id)).tickets.find((row) => row.id === ticket.id)?.resolvedAt);

    // ANIMA works now, on metadata only, and refuses clinical questions.
    const report = await insight.animaReport(dev.id);
    assert.ok(report.findings.some((finding) => finding.kind === 'DISK_FULL' && finding.clinicId === hospital.id));
    assert.match(report.dataBoundary, /Aucun contenu médical/);
    assert.equal((await insight.animaAsk(dev.id, 'Montre-moi le dossier médical du patient X')).refused, true);
    assert.equal((await insight.animaAsk(dev.id, 'Quels établissements ont des problèmes techniques ?')).refused, false);

    const overview = await insight.overview(dev.id);
    assert.ok(overview.groups >= 1);
    assert.ok(overview.activeDirectors >= 1);
    const journal = await trust.journal(dev.id, { clinicId: hospital.id });
    for (const action of ['DIRECTOR_ASSIGNED', 'LICENCE_ACTIVATED', 'LICENCE_SUSPENDED', 'INSTALLATION_REGISTERED', 'MEDICAL_ACCESS_DECIDED']) {
      assert.ok(journal.entries.some((entry) => entry.action === action), action);
    }
    const record = await organisation.clinicRecord(dev.id, hospital.id);
    assert.equal(record.group?.id, group.id);
    assert.equal(record.installations[0].keyHash, undefined);
  } finally {
    await prisma.$disconnect();
  }
});
