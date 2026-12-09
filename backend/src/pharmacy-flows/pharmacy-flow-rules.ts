/**
 * Pharmacy flows beyond the dispensing counter (pure, tested): ward
 * requisitions, returns of unused medicines and pharmacovigilance.
 */

export type RequisitionLineInput = { medicationId?: unknown; quantity?: unknown };

/** Normalised requisition lines; throws a French message when unusable. */
export function validateRequisitionLines(input: unknown): Array<{ medicationId: string; quantity: number }> {
  const rows = Array.isArray(input) ? (input as RequisitionLineInput[]) : [];
  if (!rows.length) throw new Error('Ajoutez au moins un médicament à la demande.');
  if (rows.length > 60) throw new Error('Une demande compte au plus 60 lignes.');
  const seen = new Set<string>();
  return rows.map((row) => {
    const medicationId = typeof row.medicationId === 'string' ? row.medicationId.trim() : '';
    const quantity = Number(row.quantity);
    if (!medicationId) throw new Error('Médicament manquant sur une ligne.');
    if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 10_000) throw new Error('Quantité entière entre 1 et 10 000.');
    if (seen.has(medicationId)) throw new Error('Un même médicament apparaît deux fois : regroupez les quantités.');
    seen.add(medicationId);
    return { medicationId, quantity };
  });
}

/** Status of a requisition once the pharmacist has served it. */
export function servedStatus(lines: Array<{ requested: number; served: number }>) {
  const served = lines.reduce((sum, line) => sum + line.served, 0);
  if (served === 0) return 'REFUSEE';
  return lines.every((line) => line.served >= line.requested) ? 'SERVIE' : 'PARTIELLE';
}

/** What a unit should order to get back to its agreed level (dotation). */
export const replenishment = (dotation: number, onHand: number) => Math.max(0, dotation - onHand);

export const RETURN_CONDITIONS = {
  REINTEGRABLE: 'Intact, emballage d’origine, non périmé : remis en stock',
  A_DETRUIRE: 'Entamé, abîmé, périmé ou rompu dans la chaîne du froid : à détruire',
} as const;
export type ReturnCondition = keyof typeof RETURN_CONDITIONS;
export const isReturnCondition = (value: unknown): value is ReturnCondition => typeof value === 'string' && value in RETURN_CONDITIONS;

/**
 * Splits a returned quantity over the lots it was issued from, most recent
 * issue first, never more than what each lot still has outstanding.
 */
export function allocateReturn(quantity: number, lots: Array<{ lotId: string; outstanding: number }>) {
  const allocation: Array<{ lotId: string; quantity: number }> = [];
  let remaining = quantity;
  for (const lot of lots) {
    if (remaining <= 0) break;
    const take = Math.min(lot.outstanding, remaining);
    if (take > 0) { allocation.push({ lotId: lot.lotId, quantity: take }); remaining -= take; }
  }
  if (remaining > 0) throw new Error('Quantité retournée supérieure à la quantité délivrée non encore retournée.');
  return allocation;
}

export const SERIOUSNESS = {
  DECES: 'Décès',
  MISE_EN_JEU_PRONOSTIC_VITAL: 'Mise en jeu du pronostic vital',
  HOSPITALISATION: 'Hospitalisation ou prolongation d’hospitalisation',
  INCAPACITE: 'Incapacité ou invalidité importante ou durable',
  ANOMALIE_CONGENITALE: 'Anomalie ou malformation congénitale',
  AUTRE_MEDICALEMENT_IMPORTANT: 'Autre situation médicalement importante',
} as const;
export const OUTCOMES = { GUERI: 'Guéri', EN_COURS_GUERISON: 'En cours de guérison', NON_GUERI: 'Non guéri', SEQUELLES: 'Guéri avec séquelles', DECES: 'Décès', INCONNU: 'Inconnu' } as const;
export const ACTIONS_TAKEN = { ARRET: 'Médicament arrêté', DOSE_REDUITE: 'Dose réduite', INCHANGE: 'Poursuivi sans changement', NON_APPLICABLE: 'Non applicable', INCONNU: 'Inconnu' } as const;
/** WHO-UMC causality categories. */
export const CAUSALITY = { CERTAIN: 'Certaine', PROBABLE: 'Probable', POSSIBLE: 'Possible', IMPROBABLE: 'Improbable', CONDITIONNELLE: 'Conditionnelle / non classée', INCLASSABLE: 'Inclassable' } as const;
export const CHALLENGE = { OUI: 'Oui', NON: 'Non', NON_FAIT: 'Non fait / inconnu' } as const;

/**
 * Deadline to transmit a report to the national centre, following the ICH
 * E2A expedited timelines: 7 days for a death or life-threatening reaction,
 * 15 days for another serious reaction; non-serious reports go with the
 * periodic transmission (no individual deadline).
 */
export function transmitDeadline(seriousness: readonly string[], reportedAt: Date): Date | null {
  if (seriousness.includes('DECES') || seriousness.includes('MISE_EN_JEU_PRONOSTIC_VITAL')) return new Date(reportedAt.getTime() + 7 * 86_400_000);
  if (seriousness.length) return new Date(reportedAt.getTime() + 15 * 86_400_000);
  return null;
}

/** Year-scoped document number, e.g. PV-2026-00012. */
export const yearNumber = (prefix: string, year: number, sequence: number) => `${prefix}-${year}-${String(sequence).padStart(5, '0')}`;
