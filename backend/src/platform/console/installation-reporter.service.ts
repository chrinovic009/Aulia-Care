import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { readdirSync, readFileSync, statfsSync, statSync } from 'node:fs';
import { cpus, freemem, hostname, loadavg, totalmem } from 'node:os';
import { dirname, join } from 'node:path';
import { PrismaService } from '../../prisma/prisma.service';
import { heartbeatUrl, latestBackup, percentOf } from './installation-reporter';

/**
 * Runs on each establishment's local server. When it is linked to the owner's
 * central console (AULIA_PLATFORM_URL + AULIA_INSTALLATION_KEY), it sends every
 * 5 minutes a technical heartbeat: version, resources, last backup, database
 * state. Outbound only (no port to open at the clinic) and never any clinical data.
 */
@Injectable()
export class InstallationReporterService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(InstallationReporterService.name);
  private timer: NodeJS.Timeout | null = null;
  private failures = 0;

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit() {
    const url = process.env.AULIA_PLATFORM_URL;
    const key = process.env.AULIA_INSTALLATION_KEY;
    if (process.env.NODE_ENV === 'test' || !url || !key) return;
    const run = () => { void this.send(url, key); };
    setTimeout(run, 30_000).unref?.();
    this.timer = setInterval(run, 5 * 60_000);
    this.timer.unref?.();
    this.logger.log('Installation reliée à la console plateforme : signal technique toutes les 5 minutes.');
  }

  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  private version(): string | undefined {
    if (process.env.AULIA_VERSION) return process.env.AULIA_VERSION;
    let dir = __dirname;
    for (let level = 0; level < 6; level += 1) {
      try {
        const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { name?: string; version?: string };
        if (pkg.name === '@aulia-care/backend') return pkg.version;
      } catch { /* keep walking up */ }
      dir = dirname(dir);
    }
    return undefined;
  }

  private backup() {
    const dir = process.env.AULIA_BACKUP_DIR;
    if (!dir) return {};
    try {
      const files = readdirSync(dir).map((name) => ({ name, mtimeMs: statSync(join(dir, name)).mtimeMs }));
      const last = latestBackup(files);
      return last ? { lastBackupAt: last.at.toISOString(), lastBackupOk: last.ok } : { lastBackupAt: '', lastBackupOk: false };
    } catch { return {}; }
  }

  private disk() {
    try {
      const stats = statfsSync(process.env.AULIA_DISK_PATH || '/');
      return percentOf((stats.blocks - stats.bavail) * stats.bsize, stats.blocks * stats.bsize);
    } catch { return undefined; }
  }

  async payload() {
    let database = 'ok';
    try { await this.prisma.$queryRaw`SELECT 1`; } catch { database = 'erreur'; }
    return {
      version: this.version(),
      hostname: process.env.AULIA_SERVER_NAME || hostname(),
      cpuPercent: Math.min(100, Math.round((loadavg()[0] / Math.max(1, cpus().length)) * 1000) / 10),
      memoryPercent: percentOf(totalmem() - freemem(), totalmem()),
      diskPercent: this.disk(),
      ...this.backup(),
      services: { api: 'ok', database },
    };
  }

  async send(url: string, key: string) {
    try {
      const response = await fetch(heartbeatUrl(url), { method: 'POST', headers: { 'content-type': 'application/json', 'x-aulia-installation-key': key }, body: JSON.stringify(await this.payload()), signal: AbortSignal.timeout(15_000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const answer = (await response.json().catch(() => ({}))) as { targetVersion?: string | null };
      if (this.failures) this.logger.log('Console plateforme de nouveau joignable.');
      this.failures = 0;
      if (answer.targetVersion) this.logger.log(`Mise à jour demandée par la console : version ${answer.targetVersion}.`);
    } catch (error) {
      // Internet cuts are normal in a clinic: the local service keeps running, the console shows the server offline.
      this.failures += 1;
      if (this.failures === 1 || this.failures % 12 === 0) this.logger.warn(`Console plateforme injoignable (${(error as Error).message}). Les soins continuent localement.`);
    }
  }
}
