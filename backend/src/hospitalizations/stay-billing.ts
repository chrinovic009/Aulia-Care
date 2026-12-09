import { clinicDate, clinicDaySerial } from '../core/clinic-time';

/**
 * Billing of a hospital stay: per night spent, at the price of the room.
 * A night is counted at each local midnight crossed (admitted Monday, out on
 * Wednesday: 2 nights); a stay without a night is billed one night. Long
 * stays get an interim invoice every 7 nights, the balance at discharge.
 * Pure logic: no database access.
 */
export const INTERIM_EVERY_NIGHTS = 7;

export type StayChargeKind = 'INTERIM' | 'FINAL';
export type StayCharge = { fromAt: Date; toAt: Date; nights: number; dailyRate: number; amount: number };

/** Local midnights crossed between two instants, in the establishment's time zone. */
export function nightsBetween(from: Date, to: Date, timeZone: string): number {
  if (to.getTime() <= from.getTime()) return 0;
  return Math.max(0, clinicDaySerial(clinicDate(to, timeZone)) - clinicDaySerial(clinicDate(from, timeZone)));
}

export type StayChargeInput = {
  admittedAt: Date;
  /** End of the last billed period (null when nothing was billed yet). */
  billedUntil: Date | null;
  /** Nights already billed for this stay. */
  billedNights: number;
  until: Date;
  kind: StayChargeKind;
  /** Price of one night in the current room; null when the room has no price. */
  dailyRate: number | null;
  timeZone: string;
};

/** What to bill now, or null (nothing due, or the room has no price). */
export function stayCharge(input: StayChargeInput): StayCharge | null {
  const rate = input.dailyRate === null ? NaN : Number(input.dailyRate);
  if (!Number.isFinite(rate) || rate <= 0) return null;
  const fromAt = input.billedUntil ?? input.admittedAt;
  let nights = nightsBetween(fromAt, input.until, input.timeZone);
  if (input.kind === 'INTERIM') {
    if (nights < INTERIM_EVERY_NIGHTS) return null;
  } else if (input.billedNights + nights === 0) {
    // Admitted and discharged the same day: one night is billed.
    nights = 1;
  }
  if (nights <= 0) return null;
  const toAt = input.until.getTime() > fromAt.getTime() ? input.until : fromAt;
  return { fromAt, toAt, nights, dailyRate: rate, amount: Math.round(rate * nights * 100) / 100 };
}

/** Nights spent so far and their amount not yet invoiced (for the screens). */
export function stayEstimate(input: Omit<StayChargeInput, 'kind'>) {
  const fromAt = input.billedUntil ?? input.admittedAt;
  const unbilledNights = nightsBetween(fromAt, input.until, input.timeZone);
  const rate = input.dailyRate === null ? null : Number(input.dailyRate);
  return {
    nightsSoFar: input.billedNights + unbilledNights,
    unbilledNights,
    unbilledAmount: rate && rate > 0 ? Math.round(rate * unbilledNights * 100) / 100 : null,
  };
}
