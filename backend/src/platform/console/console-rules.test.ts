import assert from 'node:assert/strict';
import test from 'node:test';
import { compareVersions, effectiveLicenceStatus, installationHealth, invoiceStatus, rolloutTargets, suspensionDue, ticketOverdue, trendPercent } from './console-rules';
import { animaFindings } from './anima-strategy';

const now = new Date('2026-12-10T12:00:00Z');
const minutesAgo = (minutes: number) => new Date(now.getTime() - minutes * 60_000);
const daysFromNow = (days: number) => new Date(now.getTime() + days * 86_400_000);

test('console : santé d’une installation selon le dernier signal', () => {
  assert.equal(installationHealth(null, now), 'NEVER_SEEN');
  assert.equal(installationHealth(minutesAgo(3), now), 'ONLINE');
  assert.equal(installationHealth(minutesAgo(30), now), 'DEGRADED');
  assert.equal(installationHealth(minutesAgo(120), now), 'OFFLINE');
});

test('console : licence, facture et suspension pour impayé', () => {
  assert.equal(effectiveLicenceStatus({ status: 'ACTIVE', endsAt: daysFromNow(-1) }, now), 'EXPIRED');
  assert.equal(effectiveLicenceStatus({ status: 'ACTIVE', endsAt: daysFromNow(30), trialEndsAt: daysFromNow(5) }, now), 'TRIAL');
  assert.equal(effectiveLicenceStatus({ status: 'SUSPENDED', endsAt: daysFromNow(30) }, now), 'SUSPENDED');
  assert.equal(invoiceStatus({ amount: 100, dueAt: daysFromNow(5), status: 'ISSUED' }, 40, now), 'PARTIAL');
  assert.equal(invoiceStatus({ amount: 100, dueAt: daysFromNow(-5), status: 'ISSUED' }, 40, now), 'OVERDUE');
  assert.equal(invoiceStatus({ amount: 100, dueAt: daysFromNow(-5), status: 'ISSUED' }, 100, now), 'PAID');
  assert.deepEqual(suspensionDue([{ dueAt: daysFromNow(-10), remaining: 50 }], 15, now), { due: false, daysLate: 10 });
  assert.equal(suspensionDue([{ dueAt: daysFromNow(-20), remaining: 50 }], 15, now).due, true);
  assert.equal(suspensionDue([{ dueAt: daysFromNow(-20), remaining: 0 }], 15, now).due, false);
});

test('console : déploiement progressif stable et comparaison de versions', () => {
  const ids = Array.from({ length: 10 }, (_, index) => `clinic-${index}`);
  const ten = rolloutTargets(ids, 10);
  const fifty = rolloutTargets(ids, 50);
  assert.equal(ten.length, 1);
  assert.equal(fifty.length, 5);
  assert.ok(ten.every((id) => fifty.includes(id)));
  assert.equal(rolloutTargets(ids, 0).length, 0);
  assert.ok(compareVersions('2.10.0', '2.9.9') > 0);
  assert.equal(compareVersions('1.0', '1.0.0'), 0);
  assert.equal(ticketOverdue({ priority: 'CRITICAL', status: 'OPEN', createdAt: minutesAgo(300) }, now), true);
  assert.equal(ticketOverdue({ priority: 'CRITICAL', status: 'RESOLVED', createdAt: minutesAgo(300) }, now), false);
  assert.equal(trendPercent(50, 100), -50);
});

test('ANIMA : constats priorisés à partir des seules métadonnées', () => {
  const findings = animaFindings({
    now,
    clinics: [{ id: 'c1', name: 'Hôpital A', status: 'ACTIVE' }, { id: 'c2', name: 'Clinique B', status: 'ACTIVE' }],
    installations: [{ clinicId: 'c1', name: 'Serveur A', lastHeartbeatAt: minutesAgo(180), lastBackupAt: daysFromNow(-3), lastBackupOk: true, diskPercent: 95, errorCount24h: 0, version: '1.0.0' }],
    licences: [{ clinicId: 'c2', status: 'ACTIVE', endsAt: daysFromNow(10), autoRenew: false, planName: 'Core' }],
    unpaid: [{ clinicId: 'c2', remaining: 300, daysLate: 20, currency: 'USD' }],
    deployments: [],
    tickets: [],
    securityEvents: [],
    logins: [{ clinicId: 'c1', current: 10, previous: 100 }],
    latestVersion: '1.2.0',
  });
  const kinds = findings.map((finding) => finding.kind);
  assert.ok(kinds.includes('INSTALLATION_OFFLINE'));
  assert.ok(kinds.includes('BACKUP_STALE'));
  assert.ok(kinds.includes('DISK_FULL'));
  assert.ok(kinds.includes('RENEWAL_RISK'));
  assert.ok(kinds.includes('USAGE_DROP'));
  assert.ok(kinds.includes('OUTDATED_VERSION'));
  assert.equal(findings[0].severity, 'CRITICAL');
  // ANIMA never carries clinical content: every finding is built from metadata fields only.
  assert.ok(findings.every((finding) => !JSON.stringify(finding).toLowerCase().includes('patient')));
});

test('signal d’installation : dernière sauvegarde et adresse de la console', async () => {
  const { latestBackup, heartbeatUrl } = await import('./installation-reporter');
  assert.equal(latestBackup([{ name: 'notes.txt', mtimeMs: 1 }]), null);
  const last = latestBackup([
    { name: 'aulia-care-1.dump.age', mtimeMs: 1000 },
    { name: 'aulia-care-1.dump.age.sha256', mtimeMs: 1001 },
    { name: 'aulia-care-2.dump.age', mtimeMs: 2000 },
  ]);
  assert.equal(last?.at.getTime(), 2000);
  assert.equal(last?.ok, false);
  assert.equal(heartbeatUrl('https://console.aulia.cd/'), 'https://console.aulia.cd/api/platform/installations/heartbeat');
  assert.equal(heartbeatUrl('https://console.aulia.cd/api'), 'https://console.aulia.cd/api/platform/installations/heartbeat');
});
