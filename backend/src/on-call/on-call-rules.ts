/**
 * Medical on-call roster rules (pure, tested).
 *
 * A line is a duty that must be covered around the clock ("Médecine interne —
 * garde sur place", "Chirurgie — astreinte"). Shifts put one person on a line
 * for a period; a person is never on two shifts at once, and uncovered
 * periods of a line are shown to the medical director before they happen.
 */

export const LINE_KINDS = {
  GARDE: 'Garde sur place',
  ASTREINTE: 'Astreinte (joignable, se déplace si appelé)',
} as const;
export type LineKind = keyof typeof LINE_KINDS;
export const isLineKind = (value: unknown): value is LineKind => typeof value === 'string' && value in LINE_KINDS;

/** Professions that take medical, obstetric, imaging, laboratory or pharmacy call. */
export const ON_CALL_ROLES = ['PHYSICIAN', 'SURGEON', 'ANESTHESIOLOGIST', 'MIDWIFE', 'RADIOLOGIST', 'LAB_MANAGER', 'PHARMACIST'] as const;

const HOUR = 3_600_000;
export const MAX_SHIFT_HOURS = 48;

export type Interval = { start: Date; end: Date };

/** Throws a French message when a shift period is not plannable. */
export function validateShiftPeriod(startsAt: Date, endsAt: Date, now: Date) {
  if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) throw new Error('Dates de garde invalides.');
  if (endsAt <= startsAt) throw new Error('La fin de garde doit suivre le début.');
  const hours = (endsAt.getTime() - startsAt.getTime()) / HOUR;
  if (hours < 1) throw new Error('Une garde dure au moins une heure.');
  if (hours > MAX_SHIFT_HOURS) throw new Error(`Une garde ne dépasse pas ${MAX_SHIFT_HOURS} heures d’affilée.`);
  if (endsAt.getTime() < now.getTime()) throw new Error('Cette période est déjà terminée.');
  if (startsAt.getTime() > now.getTime() + 366 * 24 * HOUR) throw new Error('Planning limité à un an.');
}

export const overlaps = (a: Interval, b: Interval) => a.start < b.end && b.start < a.end;

/** Periods of [from, to) covered by none of the shifts, merged and sorted. */
export function coverageGaps(shifts: Interval[], from: Date, to: Date): Interval[] {
  const sorted = shifts
    .filter((shift) => shift.end > from && shift.start < to)
    .map((shift) => ({ start: shift.start < from ? from : shift.start, end: shift.end > to ? to : shift.end }))
    .sort((a, b) => a.start.getTime() - b.start.getTime());
  const gaps: Interval[] = [];
  let cursor = from;
  for (const shift of sorted) {
    if (shift.start > cursor) gaps.push({ start: cursor, end: shift.start });
    if (shift.end > cursor) cursor = shift.end;
  }
  if (cursor < to) gaps.push({ start: cursor, end: to });
  return gaps;
}

/** Normalises the roles allowed on a line; at least one on-call profession. */
export function validateLineRoles(input: unknown): string[] {
  const roles = Array.isArray(input) ? [...new Set(input.map(String))] : [];
  const allowed = roles.filter((role) => (ON_CALL_ROLES as readonly string[]).includes(role));
  if (!allowed.length || allowed.length !== roles.length) throw new Error(`Professions de garde possibles : ${ON_CALL_ROLES.join(', ')}.`);
  return allowed;
}
