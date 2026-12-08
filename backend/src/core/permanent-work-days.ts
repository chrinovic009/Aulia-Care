/**
 * Working days of a permanent (day) rota. The establishment sets the default
 * week in its HR rules; the administrator may give one employee their own
 * rest days. Days are 1 = Monday … 7 = Sunday.
 */
export const DEFAULT_WORK_DAYS = [1, 2, 3, 4, 5, 6];

export function parseWorkDays(value: string | number[] | null | undefined): number[] | null {
  if (value === null || value === undefined) return null;
  const list = (Array.isArray(value) ? value : String(value).split(',')).map(Number).filter((day) => Number.isInteger(day) && day >= 1 && day <= 7);
  return list.length || (typeof value === 'string' && value.trim() === '') ? [...new Set(list)].sort() : null;
}

/** Own days of the employee when set, otherwise the establishment's week. */
export function permanentWorkDays(own: string | null | undefined, establishment: string | number[] | null | undefined): number[] {
  return parseWorkDays(own) ?? parseWorkDays(establishment) ?? DEFAULT_WORK_DAYS;
}

/** Weekday (1 = Monday … 7 = Sunday) of a clinic day serial. */
export const weekdayOfSerial = (serial: number) => ((new Date(serial * 86_400_000).getUTCDay() + 6) % 7) + 1;

type PolicyReader = { hrPolicy: { findUnique(args: { where: { clinicId: string }; select: { workWeekDays: true } }): Promise<{ workWeekDays: string } | null> } };

export async function establishmentWorkDays(db: PolicyReader, clinicId: string | null | undefined): Promise<string | null> {
  if (!clinicId) return null;
  return (await db.hrPolicy.findUnique({ where: { clinicId }, select: { workWeekDays: true } }))?.workWeekDays ?? null;
}

/** Whether a permanent-rota employee works on the given clinic day. */
export async function worksPermanentDay(db: PolicyReader, employee: { permanentWorkDays?: string | null; clinicId?: string | null }, daySerial: number) {
  return permanentWorkDays(employee.permanentWorkDays, await establishmentWorkDays(db, employee.clinicId)).includes(weekdayOfSerial(daySerial));
}

/** Stored form of the days sent by the administrator: null to follow the establishment. */
export function workDaysInput(value: number[] | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const days = parseWorkDays(value);
  if (!days?.length) return null;
  return days.join(',');
}
