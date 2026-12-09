import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { UnauthorizedException } from '@nestjs/common';
import { PrismaClient, RoleSlug } from '@prisma/client';
import { ClinicContextService } from '../../src/core/clinic-context.service';
import { TwoFactorService } from '../../src/auth/two-factor.service';
import { totp } from '../../src/auth/totp';
import { MessagingService } from '../../src/messaging/messaging.service';

const databaseUrl = process.env.TEST_DATABASE_URL;

test('PostgreSQL : double authentification (code à usage unique) et rappels SMS de rendez-vous via la file d’envoi', { skip: !databaseUrl }, async () => {
  if (!databaseUrl) return;
  process.env.JWT_SECRET ??= 'e2e-jwt-secret-for-sealing';
  const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  const twoFactor = new TwoFactorService(prisma as never);
  const messaging = new MessagingService(prisma as never, new ClinicContextService(prisma as never));
  const suffix = randomUUID().slice(0, 10);
  try {
    const clinic = await prisma.clinic.create({ data: { name: `Messagerie ${suffix}`, timezone: 'Africa/Lubumbashi' } });
    const clinicId = clinic.id;
    const user = (role: RoleSlug, name: string) => prisma.user.create({ data: { clinicId, primaryRole: role, email: `${name}-${suffix}@e2e.local`, username: `${name}-${suffix}`, displayName: name, firstName: name, lastName: 'E2E', passwordHash: 'x' } });
    const nurse = await user(RoleSlug.NURSE, 'inf'); const admin = await user(RoleSlug.ADMIN, 'adm');

    // Two-factor
    await twoFactor.assertLogin(nurse.id, undefined);
    const { secret } = await twoFactor.setup(nurse.id);
    const raw = secret.replace(/\s/g, '');
    const t0 = Date.now();
    await assert.rejects(() => twoFactor.enable(nurse.id, '000000', t0));
    await twoFactor.enable(nurse.id, totp(raw, t0), t0);
    await assert.rejects(() => twoFactor.assertLogin(nurse.id, undefined), UnauthorizedException);
    await assert.rejects(() => twoFactor.assertLogin(nurse.id, totp(raw, t0), t0), UnauthorizedException);
    await twoFactor.assertLogin(nurse.id, totp(raw, t0 + 30_000), t0 + 30_000);
    await assert.rejects(() => twoFactor.assertLogin(nurse.id, totp(raw, t0 + 30_000), t0 + 30_000), UnauthorizedException);
    await twoFactor.adminReset(admin.id, nurse.username);
    assert.equal((await twoFactor.status(nurse.id)).enabled, false);

    // Messaging: one reminder per appointment, opt-out respected, retries traced
    const sent: string[] = [];
    let fail = false;
    messaging.sender = async (message) => { if (fail) throw new Error('réseau'); sent.push(message.to); return { providerId: `P${sent.length}` }; };
    await messaging.saveSettings({ enabled: true, channel: 'SMS', reminderHoursBefore: 24, senderName: 'AULIA' }, { userId: admin.id });
    const patient = await prisma.patient.create({ data: { clinicId, firstName: 'Ilunga', lastName: suffix, gender: 'M', dateOfBirth: new Date('1980-01-01'), phone: '0991234567' } });
    const optedOut = await prisma.patient.create({ data: { clinicId, firstName: 'Stop', lastName: suffix, gender: 'F', dateOfBirth: new Date('1980-01-01'), phone: '0997654321', messagingOptOut: true } });
    const appointment = (patientId: string, hours: number) => prisma.appointment.create({ data: { clinicId, patientId, requestedById: admin.id, scheduledAt: new Date(Date.now() + hours * 3_600_000), durationMinutes: 30, reason: 'Contrôle' } });
    await appointment(patient.id, 10); await appointment(optedOut.id, 10); await appointment(patient.id, 72);
    const first = await messaging.tick();
    assert.equal(first.queued, 1);
    assert.deepEqual(sent, ['+243991234567']);
    assert.equal((await messaging.tick()).queued, 0);
    const outbox = await messaging.outbox({ userId: admin.id });
    assert.equal(outbox.find((row) => row.purpose === 'RAPPEL_RDV')?.status, 'SENT');
    assert.match(outbox[0].body, /Ilunga/);
    fail = true;
    const test1 = await messaging.testMessage('0848000000', { userId: admin.id });
    assert.equal(test1?.status, 'QUEUED'); assert.equal(test1?.attempts, 1); assert.equal(test1?.lastError, 'réseau');
  } finally {
    // The outbox is shared by every clinic of the test database: switch this
    // run's clinic off and drop its messages still waiting for a retry, so a
    // later run neither re-sends them nor queues new reminders for it.
    await prisma.messagingSetting.updateMany({ where: { clinic: { name: `Messagerie ${suffix}` } }, data: { enabled: false } }).catch(() => undefined);
    await prisma.outboundMessage.deleteMany({ where: { clinic: { name: `Messagerie ${suffix}` }, status: { not: 'SENT' } } }).catch(() => undefined);
    await prisma.$disconnect();
  }
});
