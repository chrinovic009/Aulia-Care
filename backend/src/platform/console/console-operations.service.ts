import { BadRequestException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash, randomBytes } from 'node:crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { ConsoleAccessService, requireText } from './console-access.service';
import { compareVersions, installationHealth, rolloutTargets } from './console-rules';

const INSTALLATION_KINDS = ['CLINIC_CORE', 'SERVER', 'BACKUP_NODE', 'GATEWAY'];
const VERSION_PATTERN = /^\d+\.\d+(?:\.\d+)?(?:-[A-Za-z0-9.]+)?$/;
const hashKey = (key: string) => createHash('sha256').update(key).digest('hex');
const percent = (value: unknown) => (value == null || value === '' ? null : Math.max(0, Math.min(100, Number(value) || 0)));
const optionalDate = (value: unknown) => {
  if (!value) return null;
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date;
};

export interface HeartbeatInput {
  version?: string; hostname?: string; cpuPercent?: number; memoryPercent?: number; diskPercent?: number;
  lastBackupAt?: string; lastBackupOk?: boolean; lastSyncAt?: string; syncBacklog?: number; errorCount24h?: number; lastError?: string;
  services?: Record<string, string>;
}

/** Installations, heartbeats, releases and progressive deployments. */
@Injectable()
export class ConsoleOperationsService {
  constructor(private readonly prisma: PrismaService, private readonly access: ConsoleAccessService) {}

  async installations(actorId: string | undefined) {
    await this.access.requireDev(actorId);
    const now = new Date();
    const rows = await this.prisma.platformInstallation.findMany({ include: { clinic: { select: { id: true, name: true, status: true } } }, orderBy: { createdAt: 'asc' } });
    // A subscription can be active while its server is offline: both states are shown side by side.
    return rows.map((row) => ({ ...row, keyHash: undefined, health: installationHealth(row.lastHeartbeatAt, now) }));
  }

  /** Registers an installation. Its key is shown once; only its hash is kept. */
  async registerInstallation(actorId: string | undefined, dto: { clinicId?: string; name?: string; kind?: string; hostname?: string }) {
    const actor = await this.access.requireDev(actorId);
    const clinic = await this.access.requireClinic(requireText(dto.clinicId, 'L’établissement'));
    const key = `aul_inst_${randomBytes(32).toString('hex')}`;
    return this.prisma.$transaction(async (tx) => {
      const installation = await tx.platformInstallation.create({ data: { clinicId: clinic.id, name: requireText(dto.name, 'Le nom', 120), kind: INSTALLATION_KINDS.includes(String(dto.kind)) ? String(dto.kind) : 'CLINIC_CORE', hostname: dto.hostname?.trim() || null, keyHash: hashKey(key) } });
      await this.access.audit(tx, { actorId: actor.id, action: 'INSTALLATION_REGISTERED', clinicId: clinic.id, target: installation.id, summary: `Installation enregistrée : ${installation.name}` });
      return { installation: { ...installation, keyHash: undefined }, installationKey: key };
    });
  }

  /**
   * Heartbeat posted by an installation with its key. Technical metrics only;
   * the payload has no field for clinical data. Returns the version it should run.
   */
  async heartbeat(key: string | undefined, dto: HeartbeatInput) {
    if (!key || !key.startsWith('aul_inst_')) throw new UnauthorizedException('Clé d’installation requise.');
    const installation = await this.prisma.platformInstallation.findUnique({ where: { keyHash: hashKey(key) } });
    if (!installation) throw new UnauthorizedException('Clé d’installation inconnue.');
    const version = dto.version && VERSION_PATTERN.test(dto.version) ? dto.version : installation.version;
    const services = dto.services && typeof dto.services === 'object' ? Object.fromEntries(Object.entries(dto.services).slice(0, 30).map(([name, state]) => [String(name).slice(0, 60), String(state).slice(0, 30)])) : undefined;
    const now = new Date();
    await this.prisma.platformInstallation.update({
      where: { id: installation.id },
      data: {
        lastHeartbeatAt: now,
        version,
        ...(dto.hostname ? { hostname: String(dto.hostname).slice(0, 120) } : {}),
        ...(dto.cpuPercent !== undefined ? { cpuPercent: percent(dto.cpuPercent) } : {}),
        ...(dto.memoryPercent !== undefined ? { memoryPercent: percent(dto.memoryPercent) } : {}),
        ...(dto.diskPercent !== undefined ? { diskPercent: percent(dto.diskPercent) } : {}),
        ...(dto.lastBackupAt !== undefined ? { lastBackupAt: optionalDate(dto.lastBackupAt), lastBackupOk: dto.lastBackupOk ?? null } : {}),
        ...(dto.lastSyncAt !== undefined ? { lastSyncAt: optionalDate(dto.lastSyncAt) } : {}),
        ...(dto.syncBacklog !== undefined ? { syncBacklog: Math.max(0, Math.trunc(Number(dto.syncBacklog) || 0)) } : {}),
        ...(dto.errorCount24h !== undefined ? { errorCount24h: Math.max(0, Math.trunc(Number(dto.errorCount24h) || 0)) } : {}),
        ...(dto.lastError !== undefined ? { lastError: dto.lastError ? String(dto.lastError).slice(0, 500) : null } : {}),
        ...(services ? { services: services as Prisma.InputJsonValue } : {}),
      },
    });
    const pending = await this.prisma.platformDeployment.findFirst({ where: { clinicId: installation.clinicId, status: { in: ['PENDING', 'IN_PROGRESS'] } }, include: { release: true }, orderBy: { createdAt: 'desc' } });
    if (pending && version && pending.release.version === version) {
      await this.prisma.platformDeployment.update({ where: { id: pending.id }, data: { status: 'SUCCEEDED', finishedAt: now, errorCount: Math.max(0, Math.trunc(Number(dto.errorCount24h) || 0)) } });
      return { ok: true, targetVersion: null };
    }
    if (pending && pending.status === 'PENDING') await this.prisma.platformDeployment.update({ where: { id: pending.id }, data: { status: 'IN_PROGRESS', startedAt: now } });
    return { ok: true, targetVersion: pending?.release.version ?? null };
  }

  // ─── Releases ───────────────────────────────────────────────────────
  async releases(actorId: string | undefined) {
    await this.access.requireDev(actorId);
    const [releases, installations, clinics] = await Promise.all([
      this.prisma.platformRelease.findMany({ include: { deployments: { include: { clinic: { select: { id: true, name: true } } }, orderBy: { createdAt: 'desc' } } }, orderBy: { createdAt: 'desc' } }),
      this.prisma.platformInstallation.findMany({ select: { clinicId: true, version: true, name: true } }),
      this.prisma.clinic.findMany({ where: { deletedAt: null }, select: { id: true, name: true } }),
    ]);
    const stable = releases.filter((release) => release.status === 'STABLE').sort((a, b) => compareVersions(b.version, a.version))[0] ?? null;
    const versions = clinics.map((clinic) => {
      const own = installations.filter((row) => row.clinicId === clinic.id && row.version);
      const version = own.map((row) => row.version!).sort(compareVersions)[0] ?? null;
      return { clinicId: clinic.id, clinicName: clinic.name, version, upToDate: Boolean(stable && version && compareVersions(version, stable.version) >= 0) };
    });
    return { releases, stableVersion: stable?.version ?? null, versions };
  }

  async createRelease(actorId: string | undefined, dto: { version?: string; channel?: string; notes?: string }) {
    const actor = await this.access.requireDev(actorId);
    const version = requireText(dto.version, 'La version', 40);
    if (!VERSION_PATTERN.test(version)) throw new BadRequestException('Version attendue au format 1.4.2.');
    return this.prisma.$transaction(async (tx) => {
      const release = await tx.platformRelease.create({ data: { version, channel: dto.channel === 'PILOT' ? 'PILOT' : 'STABLE', notes: dto.notes?.trim() || null, createdById: actor.id } });
      await this.access.audit(tx, { actorId: actor.id, action: 'RELEASE_CREATED', target: release.id, summary: `Version ${version} préparée` });
      return release;
    });
  }

  /** Publishes a release to a share of establishments; raising the share only adds establishments. */
  async rollout(actorId: string | undefined, releaseId: string, dto: { percent?: number | string; clinicIds?: string[] }) {
    const actor = await this.access.requireDev(actorId);
    const release = await this.prisma.platformRelease.findUnique({ where: { id: releaseId }, include: { deployments: true } });
    if (!release || release.status === 'WITHDRAWN') throw new NotFoundException('Version introuvable ou retirée.');
    const clinics = await this.prisma.clinic.findMany({ where: { deletedAt: null }, select: { id: true } });
    const share = Math.max(0, Math.min(100, Number(dto.percent ?? release.rolloutPercent) || 0));
    const explicit = (dto.clinicIds ?? []).filter((id) => clinics.some((clinic) => clinic.id === id));
    const targets = [...new Set([...rolloutTargets(clinics.map((clinic) => clinic.id), share), ...explicit])];
    const already = new Set(release.deployments.filter((row) => row.status !== 'ROLLED_BACK').map((row) => row.clinicId));
    const installations = await this.prisma.platformInstallation.findMany({ where: { clinicId: { in: targets } }, select: { clinicId: true, version: true } });
    return this.prisma.$transaction(async (tx) => {
      const fresh = targets.filter((id) => !already.has(id));
      for (const clinicId of fresh) {
        await tx.platformDeployment.create({ data: { clinicId, releaseId: release.id, previousVersion: installations.find((row) => row.clinicId === clinicId)?.version ?? null } });
      }
      const updated = await tx.platformRelease.update({ where: { id: release.id }, data: { rolloutPercent: Math.max(share, release.rolloutPercent), status: share >= 100 ? 'STABLE' : 'ROLLING_OUT', publishedAt: release.publishedAt ?? new Date() } });
      await this.access.audit(tx, { actorId: actor.id, action: 'UPDATE_PUBLISHED', target: release.id, summary: `Version ${release.version} publiée à ${updated.rolloutPercent} % (${fresh.length} nouvel(s) établissement(s))` });
      return { release: updated, added: fresh.length };
    });
  }

  /** Withdraws a release and sends its establishments back to the latest stable version. */
  async rollback(actorId: string | undefined, releaseId: string, reason?: string) {
    const actor = await this.access.requireDev(actorId);
    const why = requireText(reason, 'Le motif');
    const release = await this.prisma.platformRelease.findUnique({ where: { id: releaseId }, include: { deployments: true } });
    if (!release) throw new NotFoundException('Version introuvable.');
    const stable = (await this.prisma.platformRelease.findMany({ where: { status: 'STABLE', id: { not: release.id } } })).sort((a, b) => compareVersions(b.version, a.version))[0];
    if (!stable) throw new BadRequestException('Aucune version stable antérieure vers laquelle revenir.');
    return this.prisma.$transaction(async (tx) => {
      const affected = release.deployments.filter((row) => row.status !== 'ROLLED_BACK');
      await tx.platformDeployment.updateMany({ where: { releaseId: release.id, status: { not: 'ROLLED_BACK' } }, data: { status: 'ROLLED_BACK', finishedAt: new Date() } });
      for (const row of affected) await tx.platformDeployment.create({ data: { clinicId: row.clinicId, releaseId: stable.id, previousVersion: release.version } });
      await tx.platformRelease.update({ where: { id: release.id }, data: { status: 'WITHDRAWN' } });
      await this.access.audit(tx, { actorId: actor.id, action: 'UPDATE_ROLLED_BACK', target: release.id, summary: `Version ${release.version} retirée, retour à ${stable.version} pour ${affected.length} établissement(s) — ${why}` });
      return { withdrawn: release.version, stableVersion: stable.version, affected: affected.length };
    });
  }

  /** Manual report of a deployment result (technical intervention). */
  async reportDeployment(actorId: string | undefined, deploymentId: string, dto: { status?: string; errorCount?: number; lastError?: string }) {
    const actor = await this.access.requireDev(actorId);
    const status = ['PENDING', 'IN_PROGRESS', 'SUCCEEDED', 'FAILED'].includes(String(dto.status)) ? String(dto.status) : 'IN_PROGRESS';
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.platformDeployment.update({ where: { id: deploymentId }, data: { status, errorCount: Math.max(0, Math.trunc(Number(dto.errorCount) || 0)), lastError: dto.lastError?.slice(0, 500) || null, ...(status === 'SUCCEEDED' || status === 'FAILED' ? { finishedAt: new Date() } : {}) } });
      await this.access.audit(tx, { actorId: actor.id, action: 'TECHNICAL_INTERVENTION', clinicId: row.clinicId, target: row.id, summary: `Déploiement marqué ${status}${dto.lastError ? ` : ${dto.lastError.slice(0, 120)}` : ''}` });
      return row;
    });
  }
}
