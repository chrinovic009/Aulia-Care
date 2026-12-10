/**
 * Pure helpers of the installation reporter (testable without a server).
 */

/** The newest backup of the directory and whether its checksum file is beside it. */
export function latestBackup(files: Array<{ name: string; mtimeMs: number }>): { at: Date; ok: boolean } | null {
  const dumps = files.filter((file) => /^aulia-care-.*\.dump(\.age)?$/.test(file.name));
  if (!dumps.length) return null;
  const newest = dumps.reduce((best, file) => (file.mtimeMs > best.mtimeMs ? file : best));
  return { at: new Date(newest.mtimeMs), ok: files.some((file) => file.name === `${newest.name}.sha256`) };
}

/** Heartbeat address on the owner's central platform (accepts the base with or without /api). */
export function heartbeatUrl(platformUrl: string): string {
  const base = platformUrl.trim().replace(/\/+$/, '');
  return `${base.endsWith('/api') ? base : `${base}/api`}/platform/installations/heartbeat`;
}

export const percentOf = (used: number, total: number): number | undefined => (total > 0 ? Math.round((used / total) * 1000) / 10 : undefined);
