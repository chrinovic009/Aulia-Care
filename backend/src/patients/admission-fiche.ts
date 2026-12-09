/**
 * The admission form (fiche) of a returning patient, as each establishment
 * decides: still valid for N days after the last paid one (nothing to pay),
 * and/or a lower price for a patient who already had one, or the same price
 * as a new patient (neither rule set). Pure logic, plus one query helper.
 */
export type FichePolicy = { validityDays: number | null; returningDiscountPercent: number | null };
export type FicheRule = 'STANDARD' | 'STILL_VALID' | 'RETURNING_DISCOUNT';
export type FicheDecision = { amount: number; rule: FicheRule; note: string | null };

const DAY = 86_400_000;
export const NO_FICHE_POLICY: FichePolicy = { validityDays: null, returningDiscountPercent: null };

/** Validated policy: validity from 1 to 365 days, discount from 1 to 100 %; empty means not used. */
export function normalizeFichePolicy(validityDays: unknown, discount: unknown): FichePolicy {
  const days = validityDays === null || validityDays === undefined || validityDays === '' ? null : Number(validityDays);
  const percent = discount === null || discount === undefined || discount === '' ? null : Number(discount);
  if (days !== null && (!Number.isInteger(days) || days < 1 || days > 365)) throw new RangeError('La validité de la fiche se compte en jours, de 1 à 365.');
  if (percent !== null && (!Number.isInteger(percent) || percent < 1 || percent > 100)) throw new RangeError('La réduction pour les anciens patients va de 1 à 100 %.');
  return { validityDays: days, returningDiscountPercent: percent };
}

/** What a returning patient pays for the fiche today. `lastPaidAt`: date of the last fiche actually paid. */
export function ficheDecision(policy: FichePolicy, basePrice: number, lastPaidAt: Date | null, now: Date): FicheDecision {
  if (!lastPaidAt) return { amount: basePrice, rule: 'STANDARD', note: null };
  if (policy.validityDays && now.getTime() - lastPaidAt.getTime() <= policy.validityDays * DAY) {
    const paid = lastPaidAt.toLocaleDateString('fr-FR', { timeZone: 'Africa/Lubumbashi' });
    return { amount: 0, rule: 'STILL_VALID', note: `Fiche encore valable (payée le ${paid}, valable ${policy.validityDays} jours)` };
  }
  if (policy.returningDiscountPercent) {
    const amount = Math.round(basePrice * (100 - policy.returningDiscountPercent)) / 100;
    return { amount, rule: 'RETURNING_DISCOUNT', note: `Tarif ancien patient (−${policy.returningDiscountPercent} %)` };
  }
  return { amount: basePrice, rule: 'STANDARD', note: null };
}

type FicheDb = {
  admissionFichePolicy: { findUnique(args: { where: { clinicId: string }; select: { validityDays: true; returningDiscountPercent: true } }): Promise<FichePolicy | null> };
  invoice: { findFirst(args: object): Promise<{ issuedAt: Date } | null> };
};

/** The decision for a patient of the establishment (new patient: the standard price). */
export async function decideAdmissionFiche(db: FicheDb, clinicId: string, patientId: string | null, basePrice: number, now = new Date()): Promise<FicheDecision> {
  if (!patientId) return { amount: basePrice, rule: 'STANDARD', note: null };
  const policy = (await db.admissionFichePolicy.findUnique({ where: { clinicId }, select: { validityDays: true, returningDiscountPercent: true } })) ?? NO_FICHE_POLICY;
  if (!policy.validityDays && !policy.returningDiscountPercent) return { amount: basePrice, rule: 'STANDARD', note: null };
  const last = await db.invoice.findFirst({
    where: { clinicId, patientId, type: 'ADMISSION_FEE', status: { in: ['PAID', 'COVERED'] }, totalAmount: { gt: 0 }, deletedAt: null },
    orderBy: { issuedAt: 'desc' },
    select: { issuedAt: true },
  });
  return ficheDecision(policy, basePrice, last?.issuedAt ?? null, now);
}
