import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { PrismaClient, RoleSlug } from '@prisma/client';
import { ClinicContextService } from '../../src/core/clinic-context.service';
import { PatientSummaryService } from '../../src/patient-summary/patient-summary.service';
import { MonitorGatewayService } from '../../src/wearables/monitor-gateway.service';

const databaseUrl = process.env.TEST_DATABASE_URL;

test('PostgreSQL : un moniteur alimente la feuille d’anesthésie sans doublon, et la synthèse patient est datée', { skip: !databaseUrl }, async () => {
  if (!databaseUrl) return;
  const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  const monitors = new MonitorGatewayService(prisma as never);
  const summaries = new PatientSummaryService(prisma as never, new ClinicContextService(prisma as never));
  const suffix = randomUUID().slice(0, 10);
  let clinicId: string | undefined;
  try {
    const clinic = await prisma.clinic.create({ data: { name: `Bloc ${suffix}`, timezone: 'Africa/Lubumbashi' } });
    clinicId = clinic.id;
    const user = (role: RoleSlug, name: string) => prisma.user.create({ data: { clinicId: clinic.id, primaryRole: role, email: `${name}-${suffix}@e2e.local`, username: `${name}-${suffix}`, displayName: name, firstName: name, lastName: 'E2E', passwordHash: 'x' } });
    const anesthesiologist = await user(RoleSlug.ANESTHESIOLOGIST, 'anesth');
    const patient = await prisma.patient.create({ data: { clinicId: clinic.id, firstName: 'Kalala', lastName: suffix, gender: 'F', dateOfBirth: new Date('1990-01-01') } });
    await prisma.allergy.create({ data: { patientId: patient.id, substance: 'Pénicilline', severity: 'SEVERE' } });
    const unit = await prisma.careUnit.create({ data: { clinicId: clinic.id, kind: 'SURGERY', code: `BLOC-${suffix}`, name: 'Bloc' } });
    const episode = await prisma.careEpisode.create({ data: { clinicId: clinic.id, patientId: patient.id, careUnitId: unit.id, createdById: anesthesiologist.id, status: 'IN_PROGRESS' } });
    const monitor = await prisma.careResource.create({ data: { clinicId: clinic.id, careUnitId: unit.id, kind: 'MACHINE', code: 'MON-1', label: 'Moniteur salle 1', assignedEpisodeId: episode.id } });

    const at = new Date(Date.now() - 60_000).toISOString();
    const first = await monitors.ingest({ clinicId: clinic.id, resourceId: monitor.id, readings: [{ at, hr: 76, sbp: 121, spo2: 300 }] });
    assert.equal(first.accepted, 1);
    const replay = await monitors.ingest({ clinicId: clinic.id, resourceId: monitor.id, readings: [{ at, hr: 76, sbp: 121 }] });
    assert.equal(replay.accepted, 0);
    const stored = await prisma.careEvent.findMany({ where: { episodeId: episode.id, type: 'ANESTHESIA_VITALS' } });
    assert.equal(stored.length, 1);
    assert.equal((stored[0].payload as Record<string, unknown>).source, 'MONITOR');
    assert.equal((stored[0].payload as Record<string, unknown>).spo2, undefined);

    await prisma.nursingAct.create({ data: { clinicId: clinic.id, service: 'INTERNAL_MEDICINE', actCode: 'VITALS', patientId: patient.id, authorId: anesthesiologist.id, values: { temperature: 38.9 }, alert: true, alertReasons: ['Fièvre'] } });
    const summary = await summaries.summary(patient.id, { userId: anesthesiologist.id });
    assert.equal(summary.allergies[0].substance, 'Pénicilline');
    assert.equal(summary.measures.find((item) => item.key === 'temperature')?.latest.value, '38.9');
    assert.equal(summary.alerts.length, 1);
    assert.ok(summary.recentEvents.some((event) => event.type === 'ANESTHESIA_VITALS'));
  } finally {
    if (clinicId) {
      await prisma.careResource.deleteMany({ where: { clinicId } }).catch(() => undefined);
      await prisma.nursingAct.deleteMany({ where: { clinicId } }).catch(() => undefined);
      await prisma.allergy.deleteMany({ where: { patient: { clinicId } } }).catch(() => undefined);
    }
    await prisma.$disconnect();
  }
});
