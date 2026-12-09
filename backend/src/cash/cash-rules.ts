/** Cash desk rules shared by payments, deposits and sessions (pure, tested). */
export type Currency = 'CDF' | 'USD';
export const CURRENCIES: Currency[] = ['CDF', 'USD'];
export const round2 = (value: number) => Math.round(value * 100) / 100;

/** CDF value of an amount handed over in a currency, at the rate of the day. */
export function toCdf(paidAmount: number, currency: Currency, usdToCdf: number | null): number {
  if (!Number.isFinite(paidAmount) || paidAmount <= 0) throw new Error('Montant invalide.');
  if (currency === 'CDF') return round2(paidAmount);
  if (!usdToCdf || usdToCdf <= 0) throw new Error('Le taux USD/CDF du jour n’est pas encore fixé : la finance doit le saisir.');
  return round2(paidAmount * usdToCdf);
}

export type Movement = { currency: string; amount: number; direction: 'IN' | 'OUT' };

/** Cash that should be in the drawer: opening float + cash received − cash paid out, per currency. */
export function expectedCash(opening: { CDF: number; USD: number }, movements: Movement[]) {
  const result = { CDF: opening.CDF, USD: opening.USD };
  for (const movement of movements) {
    const key = movement.currency === 'USD' ? 'USD' : 'CDF';
    result[key] = round2(result[key] + (movement.direction === 'IN' ? movement.amount : -movement.amount));
  }
  return result;
}

/** Ageing of unpaid invoices: 0-30, 31-60, 61-90, more than 90 days. */
export function ageBucket(issuedAt: Date, now = new Date()): '0-30' | '31-60' | '61-90' | '90+' {
  const days = Math.floor((now.getTime() - issuedAt.getTime()) / 86_400_000);
  return days <= 30 ? '0-30' : days <= 60 ? '31-60' : days <= 90 ? '61-90' : '90+';
}
