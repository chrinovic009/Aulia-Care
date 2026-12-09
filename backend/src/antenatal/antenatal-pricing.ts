/**
 * How the establishment bills the antenatal consultation (CPN). It chooses,
 * and may change at any time: free, a price per visit, or a package paid once
 * for the whole pregnancy. Each invoice keeps the price of its day.
 */
export type AntenatalBillingMode = 'FREE' | 'PER_VISIT' | 'PER_PREGNANCY';
export type AntenatalPricing = { mode: AntenatalBillingMode; amount: number };
export type AntenatalCharge = { label: string; amount: number };

export const ANTENATAL_BILLING_MODES: AntenatalBillingMode[] = ['FREE', 'PER_VISIT', 'PER_PREGNANCY'];
export const FREE_ANTENATAL: AntenatalPricing = { mode: 'FREE', amount: 0 };

/** Validated pricing: a paying mode needs a positive amount; free is always 0. */
export function normalizeAntenatalPricing(mode: unknown, amount: unknown): AntenatalPricing {
  if (!ANTENATAL_BILLING_MODES.includes(mode as AntenatalBillingMode)) throw new RangeError('Mode de facturation CPN inconnu.');
  if (mode === 'FREE') return FREE_ANTENATAL;
  const value = Number(amount);
  if (!Number.isFinite(value) || value <= 0) throw new RangeError('Indiquez le prix de la CPN (en CDF), ou choisissez « Gratuite ».');
  if (value > 100_000_000) throw new RangeError('Prix de la CPN trop élevé.');
  return { mode: mode as AntenatalBillingMode, amount: Math.round(value * 100) / 100 };
}

/**
 * What the reception bills when it opens a pregnancy follow-up (moment
 * OPEN, first visit included) or records the arrival for a later visit.
 */
export function antenatalCharge(pricing: AntenatalPricing | null | undefined, moment: 'OPEN' | 'ARRIVAL', visitNumber: number): AntenatalCharge | null {
  if (!pricing || pricing.mode === 'FREE' || !(pricing.amount > 0)) return null;
  if (pricing.mode === 'PER_PREGNANCY') return moment === 'OPEN' ? { label: 'Forfait CPN — suivi de grossesse (toutes les visites)', amount: pricing.amount } : null;
  return { label: `Consultation prénatale — CPN ${visitNumber}`, amount: pricing.amount };
}
