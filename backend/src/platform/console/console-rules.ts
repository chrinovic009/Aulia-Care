/**
 * Pure rules of the platform console. They work on technical metadata and
 * aggregates only, so they can be unit-tested and reused by ANIMA.
 */

export const DAY_MS = 24 * 60 * 60 * 1000;

export const LICENCE_STATUSES = ['TRIAL', 'ACTIVE', 'SUSPENDED', 'EXPIRED', 'CANCELLED'] as const;
export type LicenceStatus = (typeof LICENCE_STATUSES)[number];

export const DIRECTOR_FUNCTIONS = ['DIRECTION', 'FINANCE', 'RH', 'MEDICAL', 'QUALITE', 'LOGISTIQUE', 'TECHNIQUE'] as const;

export type InstallationHealth = 'ONLINE' | 'DEGRADED' | 'OFFLINE' | 'NEVER_SEEN';

/** A heartbeat every 5 minutes is expected; 15 minutes of silence is degraded, 1 hour offline. */
export function installationHealth(lastHeartbeatAt: Date | null | undefined, now: Date): InstallationHealth {
  if (!lastHeartbeatAt) return 'NEVER_SEEN';
  const age = now.getTime() - lastHeartbeatAt.getTime();
  if (age <= 15 * 60 * 1000) return 'ONLINE';
  if (age <= 60 * 60 * 1000) return 'DEGRADED';
  return 'OFFLINE';
}

export function daysUntil(date: Date, now: Date): number {
  return Math.ceil((date.getTime() - now.getTime()) / DAY_MS);
}

/** Effective state of a licence at a given time (an ACTIVE licence past its end is EXPIRED). */
export function effectiveLicenceStatus(licence: { status: string; endsAt: Date; trialEndsAt?: Date | null }, now: Date): LicenceStatus {
  if (licence.status === 'SUSPENDED' || licence.status === 'CANCELLED') return licence.status;
  if (licence.endsAt.getTime() < now.getTime()) return 'EXPIRED';
  if (licence.trialEndsAt && licence.trialEndsAt.getTime() >= now.getTime()) return 'TRIAL';
  return licence.status === 'TRIAL' ? 'TRIAL' : 'ACTIVE';
}

export function addMonths(date: Date, months: number): Date {
  const next = new Date(date.getTime());
  next.setUTCMonth(next.getUTCMonth() + months);
  return next;
}

/** Invoice status from its amount, payments and refunds. */
export function invoiceStatus(invoice: { amount: number; dueAt: Date; status: string }, paid: number, now: Date): string {
  if (invoice.status === 'CANCELLED') return 'CANCELLED';
  const remaining = round2(invoice.amount - paid);
  if (remaining <= 0) return 'PAID';
  if (invoice.dueAt.getTime() < now.getTime()) return 'OVERDUE';
  return paid > 0 ? 'PARTIAL' : 'ISSUED';
}

export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Contractual suspension rule: a licence may be suspended for non-payment only
 * when one of its invoices is still unpaid after due date + grace days.
 * The rule proposes; the owner decides (hospital care must never stop silently).
 */
export function suspensionDue(invoices: Array<{ dueAt: Date; remaining: number }>, graceDays: number, now: Date): { due: boolean; daysLate: number } {
  let daysLate = 0;
  for (const invoice of invoices) {
    if (invoice.remaining <= 0) continue;
    daysLate = Math.max(daysLate, Math.floor((now.getTime() - invoice.dueAt.getTime()) / DAY_MS));
  }
  return { due: daysLate > graceDays, daysLate };
}

/**
 * Progressive rollout: the establishments that receive a release at a given
 * percentage. The order is stable (by id hash) so raising the percentage only adds establishments.
 */
export function rolloutTargets(clinicIds: string[], percent: number): string[] {
  const bounded = Math.max(0, Math.min(100, Math.round(percent)));
  const ordered = [...clinicIds].sort((a, b) => stableHash(a) - stableHash(b) || a.localeCompare(b));
  const count = bounded === 0 ? 0 : Math.max(1, Math.ceil((ordered.length * bounded) / 100));
  return ordered.slice(0, count);
}

function stableHash(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** Compares dotted versions ("2.10.1" > "2.9.4"). */
export function compareVersions(a: string, b: string): number {
  const left = a.split(/[.-]/).map((part) => Number.parseInt(part, 10) || 0);
  const right = b.split(/[.-]/).map((part) => Number.parseInt(part, 10) || 0);
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const diff = (left[index] ?? 0) - (right[index] ?? 0);
    if (diff) return diff;
  }
  return 0;
}

/** Ticket priority order and resolution targets (hours). */
export const TICKET_PRIORITIES = ['CRITICAL', 'HIGH', 'NORMAL', 'LOW'] as const;
export const TICKET_TARGET_HOURS: Record<string, number> = { CRITICAL: 4, HIGH: 24, NORMAL: 72, LOW: 168 };

export function ticketOverdue(ticket: { priority: string; status: string; createdAt: Date }, now: Date): boolean {
  if (ticket.status === 'RESOLVED' || ticket.status === 'CLOSED') return false;
  const target = TICKET_TARGET_HOURS[ticket.priority] ?? TICKET_TARGET_HOURS.NORMAL;
  return now.getTime() - ticket.createdAt.getTime() > target * 60 * 60 * 1000;
}

/** Usage trend between two equal periods, in percent (null when there is no baseline). */
export function trendPercent(current: number, previous: number): number | null {
  if (previous <= 0) return current > 0 ? null : 0;
  return Math.round(((current - previous) / previous) * 100);
}
