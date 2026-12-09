/**
 * Calendar of the focused antenatal care (CPN recentrée): four planned
 * contacts, the first as early as possible (before 16 weeks), then between
 * 24 and 28 weeks, around 32 weeks and at 36 weeks. A woman who comes late
 * has her first contact the day she comes, then the slots still ahead.
 */

export const DAY_MS = 86_400_000;
const WEEK_MS = 7 * DAY_MS;

export type CpnSlot = { key: string; label: string; fromWeek: number; toWeek: number; target: string };

export const CPN_SLOTS: CpnSlot[] = [
  { key: 'T1', label: 'Premier trimestre', fromWeek: 0, toWeek: 16, target: 'avant 16 semaines' },
  { key: 'T2', label: 'Deuxième trimestre', fromWeek: 24, toWeek: 28, target: 'entre 24 et 28 semaines' },
  { key: 'T3', label: 'Troisième trimestre', fromWeek: 30, toWeek: 34, target: 'vers 32 semaines' },
  { key: 'T4', label: 'Fin de grossesse', fromWeek: 36, toWeek: 40, target: 'à 36 semaines' },
];

/** Term after which the follow-up continues by extra visits until delivery. */
export const TERM_WEEKS = 40;

export const startOfDay = (date: Date) => new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));

export const gestationalWeeks = (lastMenstrualPeriod: Date, at: Date) =>
  Math.max(0, Math.floor((at.getTime() - lastMenstrualPeriod.getTime()) / WEEK_MS));

/** Naegele: 280 days after the first day of the last menstrual period. */
export const expectedDelivery = (lastMenstrualPeriod: Date) => new Date(lastMenstrualPeriod.getTime() + 280 * DAY_MS);

export const weekDate = (lastMenstrualPeriod: Date, week: number) => new Date(lastMenstrualPeriod.getTime() + week * WEEK_MS);

export type PlannedVisit = { number: number; windowStart: Date; windowEnd: Date; slot: CpnSlot | null };

/** The contacts to plan when the follow-up is opened today. */
export function planVisits(lastMenstrualPeriod: Date, now: Date): PlannedVisit[] {
  const weeks = gestationalWeeks(lastMenstrualPeriod, now);
  const today = startOfDay(now);
  const current = CPN_SLOTS.find((slot) => weeks >= slot.fromWeek && weeks <= slot.toWeek) ?? null;
  const visits: PlannedVisit[] = [{
    number: 1,
    windowStart: today,
    windowEnd: new Date(Math.max(today.getTime() + DAY_MS - 1, current ? weekDate(lastMenstrualPeriod, current.toWeek + 1).getTime() - 1 : 0)),
    slot: current,
  }];
  for (const slot of CPN_SLOTS) {
    if (slot.fromWeek <= weeks) continue;
    visits.push({
      number: visits.length + 1,
      windowStart: weekDate(lastMenstrualPeriod, slot.fromWeek),
      windowEnd: new Date(weekDate(lastMenstrualPeriod, slot.toWeek + 1).getTime() - 1),
      slot,
    });
  }
  return visits;
}

/** The slot a visit window belongs to (null for an extra visit). */
export function slotOf(lastMenstrualPeriod: Date, windowStart: Date, windowEnd: Date): CpnSlot | null {
  const from = gestationalWeeks(lastMenstrualPeriod, windowStart);
  const to = gestationalWeeks(lastMenstrualPeriod, windowEnd);
  return CPN_SLOTS.find((slot) => (from >= slot.fromWeek && from <= slot.toWeek) || (to >= slot.fromWeek && to <= slot.toWeek)) ?? null;
}

export type PreviousCare = { completedAt: Date; care: string[] };

/**
 * What the nurse should do at this visit, from the age of the pregnancy and
 * what was already given at the previous visits.
 */
export function recommendations(weeks: number, visitNumber: number, previous: PreviousCare[], now: Date): string[] {
  const list = ['Tension artérielle, poids et température', 'Rechercher chacun des signes de danger', 'Fer et acide folique'];
  const given = (item: string) => previous.filter((visit) => visit.care.includes(item)).sort((a, b) => b.completedAt.getTime() - a.completedAt.getTime());
  if (visitNumber === 1) list.push('Examens : VIH, syphilis, hémoglobine, groupe sanguin et rhésus, albumine', 'Remettre une moustiquaire imprégnée (MILDA)');
  const td = given('td');
  if (td.length === 0) list.push('Vaccin Td : première dose');
  else if (td.length === 1 && now.getTime() - td[0].completedAt.getTime() >= 28 * DAY_MS) list.push('Vaccin Td : deuxième dose (4 semaines après la première)');
  if (weeks >= 13) {
    const sp = given('sp');
    if (!sp.length || now.getTime() - sp[0].completedAt.getTime() >= 28 * DAY_MS) list.push(`TPI : dose ${sp.length + 1} de sulfadoxine-pyriméthamine (au moins un mois entre deux doses)`);
  }
  if (weeks >= 13 && weeks <= 27 && !given('deworming').length) list.push('Déparasitage au mébendazole (deuxième trimestre)');
  if (weeks >= 20) list.push('Hauteur utérine, bruits du cœur fœtal et mouvements du bébé');
  if (weeks >= 36) list.push('Présentation du bébé', 'Plan d’accouchement : lieu, transport, accompagnant', 'Allaitement et planification familiale après l’accouchement');
  return list;
}

/** The registered sex of a patient: free text in older records ("F", "Femme", "female"…). */
export function isFemale(gender?: string | null) {
  const value = (gender ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();
  return ['f', 'femme', 'feminin', 'female', 'woman', 'fille'].includes(value);
}
