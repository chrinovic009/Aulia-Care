/**
 * Recurring rounds: a care or a gesture repeated every N minutes for a
 * patient. The occurrences are computed from the start and the interval;
 * each one is attested once. Pure logic: no database access.
 */
export const ROUND_INTERVALS = [15, 30, 60, 120, 180, 240, 360, 480, 720, 1440] as const;

/** Emergency reassessment after triage: the more serious, the more often. */
export const TRIAGE_REASSESSMENT_MINUTES: Record<string, number> = { '1': 15, '2': 15, '3': 30, '4': 60, '5': 120 };

/** Gestures that a nurse may put on a recurring watch, with their usual rhythm. */
export const WATCHABLE_ACTS: Record<string, number> = {
  LABOR_WATCH: 30, POSTPARTUM: 30, POSTOP_WATCH: 60, RECOVERY_WATCH: 15, MONITORING: 60, GLASGOW: 60,
  FLUID_BALANCE: 240, INCUBATOR: 180, GLYCEMIA: 360, PAIN: 240, DEHYDRATION: 120, PEDIATRIC_VITALS: 240, TRIAGE: 30,
  CLOSE_WATCH: 30, MATERNAL_WATCH: 60, FETAL_WATCH: 30, NEONATAL_CARE: 180,
};

/** Gestures whose recording ends a watch: the delivery ends the labour watch, the medical decision the reassessment. */
export const ENDING_ACTS: Record<string, { actCode: string; when?: (values: Record<string, unknown>) => boolean }> = {
  POSTPARTUM: { actCode: 'LABOR_WATCH' },
  FIRST_AID: { actCode: 'TRIAGE', when: (values) => ['PHYSICIAN', 'ICU', 'SURGERY', 'DECEASED'].includes(String(values.outcome ?? '')) },
};

export type ScheduleTiming = { startsAt: Date; intervalMinutes: number; endsAt: Date | null; stoppedAt: Date | null };
export type RoundState = 'DONE' | 'PROBLEM' | 'MISSED' | 'OVERDUE' | 'PENDING';

const MINUTE = 60_000;

export function assertInterval(minutes: number) {
  if (!Number.isInteger(minutes) || minutes < 15 || minutes > 1440) throw new RangeError('Le rythme doit être compris entre 15 minutes et 24 heures.');
}

/** Time after which a round not yet attested is late. */
export const graceMinutes = (intervalMinutes: number) => Math.min(30, Math.max(5, Math.floor(intervalMinutes / 4)));

/** End of the schedule: its planned end or its stop, whichever comes first. */
const endOf = (schedule: ScheduleTiming) => {
  const ends = [schedule.endsAt, schedule.stoppedAt].filter((date): date is Date => Boolean(date)).map((date) => date.getTime());
  return ends.length ? Math.min(...ends) : Infinity;
};

/** Occurrences of a schedule within [from, to], at most `max`. */
export function occurrences(schedule: ScheduleTiming, from: Date, to: Date, max = 96): Date[] {
  const step = schedule.intervalMinutes * MINUTE;
  const start = schedule.startsAt.getTime();
  const last = Math.min(to.getTime(), endOf(schedule));
  if (step <= 0 || last < start) return [];
  const first = Math.max(0, Math.ceil((from.getTime() - start) / step));
  const result: Date[] = [];
  for (let k = first; result.length < max; k++) {
    const time = start + k * step;
    if (time > last) break;
    result.push(new Date(time));
  }
  return result;
}

/** Is `dueAt` a real occurrence of the schedule (not after its end)? */
export function isOccurrence(schedule: ScheduleTiming, dueAt: Date): boolean {
  const offset = dueAt.getTime() - schedule.startsAt.getTime();
  return offset >= 0 && offset % (schedule.intervalMinutes * MINUTE) === 0 && dueAt.getTime() <= endOf(schedule);
}

export function roundState(dueAt: Date, now: Date, intervalMinutes: number, recorded?: 'DONE' | 'PROBLEM' | 'MISSED' | null): RoundState {
  if (recorded) return recorded;
  return now.getTime() > dueAt.getTime() + graceMinutes(intervalMinutes) * MINUTE ? 'OVERDUE' : 'PENDING';
}

/**
 * The round a gesture just recorded attests: the occurrence not yet attested
 * closest to now, among those due from one interval ago to half an interval
 * ahead (a gesture done a little early counts for the coming round). Null
 * when none is that close: an old missed round stays missed.
 */
export function occurrenceAttestedBy(schedule: ScheduleTiming, attested: Set<number>, now: Date): Date | null {
  const step = schedule.intervalMinutes * MINUTE;
  const candidates = occurrences(schedule, new Date(now.getTime() - step), new Date(now.getTime() + step / 2), 8)
    .filter((date) => !attested.has(date.getTime()))
    .sort((a, b) => Math.abs(a.getTime() - now.getTime()) - Math.abs(b.getTime() - now.getTime()));
  return candidates[0] ?? null;
}
