/** Hospital indicators (pure, tested). Days are counted as 24 h periods, prorated. */
const DAY = 86_400_000;

/** Patient-days a stay contributes inside [from, to). */
export function patientDaysInWindow(admittedAt: Date, dischargedAt: Date | null, from: Date, to: Date) {
  const start = Math.max(admittedAt.getTime(), from.getTime());
  const end = Math.min((dischargedAt ?? to).getTime(), to.getTime());
  return end > start ? (end - start) / DAY : 0;
}

/** Bed occupancy rate (%) = patient-days / (beds × days of the period). */
export function occupancyRate(patientDays: number, beds: number, from: Date, to: Date) {
  const days = (to.getTime() - from.getTime()) / DAY;
  if (beds <= 0 || days <= 0) return null;
  return round1((patientDays / (beds * days)) * 100);
}

/** Average length of stay (days) of the stays that ended in the period. */
export function averageLengthOfStay(stays: Array<{ admittedAt: Date; dischargedAt: Date }>) {
  if (!stays.length) return null;
  return round1(stays.reduce((sum, stay) => sum + Math.max(0, stay.dischargedAt.getTime() - stay.admittedAt.getTime()) / DAY, 0) / stays.length);
}

/** Hospital mortality (%) = in-hospital deaths / (discharges + in-hospital deaths) of the period. */
export function mortalityRate(deaths: number, discharges: number) {
  const exits = deaths + discharges;
  return exits ? round1((deaths / exits) * 100) : null;
}

/** Bed turnover: exits per bed over the period. */
export function turnover(exits: number, beds: number) {
  return beds > 0 ? round1(exits / beds) : null;
}

export const round1 = (value: number) => Math.round(value * 10) / 10;
