import { createHash } from 'node:crypto';

/**
 * Tax invoice normalisation (facture normalisée, DGI — RDC), pure and tested.
 *
 * Aulia Care does not simulate the certified electronic fiscal device (DEF):
 * the establishment normalises each invoice on its device and records here
 * the elements the device returns (DEF code, counters, date, QR content).
 * Only then is the invoice printed as "facture normalisée"; until then it is
 * marked as not normalised. The formats of these elements are those of the
 * certified device and are not invented here beyond basic sanity checks.
 */

export const BUYER_TYPES = {
  PARTICULIER: 'Particulier (patient)',
  ENTREPRISE: 'Entreprise (NIF requis)',
  ORGANISME_PUBLIC: 'Organisme public / ONG',
} as const;
export type BuyerType = keyof typeof BUYER_TYPES;

const IDENT = /^[A-Za-z0-9][A-Za-z0-9 ./-]{2,39}$/;
const DEF_CODE = /^[A-Za-z0-9][A-Za-z0-9-/]{7,99}$/;
const clean = (value: unknown, max: number) => (typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null);

export function validateSettings(input: { enabled?: unknown; nif?: unknown; defNim?: unknown }) {
  const enabled = input.enabled === true;
  const nif = clean(input.nif, 40);
  const defNim = clean(input.defNim, 40);
  if (nif && !IDENT.test(nif)) throw new Error('NIF : lettres, chiffres, points ou tirets (3 à 40 caractères).');
  if (defNim && !IDENT.test(defNim)) throw new Error('Identifiant du DEF : lettres, chiffres, points ou tirets.');
  if (enabled && (!nif || !defNim)) throw new Error('Pour activer la facture normalisée : NIF de l’établissement et identifiant du dispositif fiscal (DEF) requis.');
  return { enabled, nif, defNim };
}

export type NormalizationInput = { buyerType?: unknown; buyerName?: unknown; buyerNif?: unknown; defCode?: unknown; defCounters?: unknown; defDateTime?: unknown; qrPayload?: unknown };

export function validateNormalization(input: NormalizationInput, invoiceIssuedAt: Date, now: Date) {
  const buyerType = typeof input.buyerType === 'string' && input.buyerType in BUYER_TYPES ? (input.buyerType as BuyerType) : null;
  if (!buyerType) throw new Error('Type d’acheteur requis.');
  const buyerName = clean(input.buyerName, 200);
  const buyerNif = clean(input.buyerNif, 40);
  if (buyerType === 'ENTREPRISE' && (!buyerName || !buyerNif)) throw new Error('Facture à une entreprise : raison sociale et NIF de l’acheteur requis.');
  if (buyerNif && !IDENT.test(buyerNif)) throw new Error('NIF de l’acheteur invalide.');
  const defCode = clean(input.defCode, 100);
  if (!defCode || !DEF_CODE.test(defCode)) throw new Error('Code DEF/DGI tel qu’imprimé par le dispositif (8 caractères au moins).');
  const defCounters = clean(input.defCounters, 100);
  if (!defCounters) throw new Error('Compteurs du dispositif requis (tels qu’imprimés).');
  const defDateTime = new Date(String(input.defDateTime ?? ''));
  if (Number.isNaN(defDateTime.getTime())) throw new Error('Date et heure du dispositif requises.');
  if (defDateTime.getTime() > now.getTime() + 5 * 60_000) throw new Error('La date du dispositif ne peut pas être dans le futur.');
  if (defDateTime.getTime() < invoiceIssuedAt.getTime() - 86_400_000) throw new Error('La normalisation ne peut pas précéder l’émission de la facture.');
  const qrPayload = clean(input.qrPayload, 2000);
  return { buyerType, buyerName, buyerNif, defCode, defCounters, defDateTime, qrPayload };
}

export function normalizationHash(value: { invoiceId: string; totalAmount: string; defCode: string; defCounters: string; defNim: string; defDateTime: string; buyerNif: string | null }) {
  return createHash('sha256').update(JSON.stringify([value.invoiceId, value.totalAmount, value.defCode, value.defCounters, value.defNim, value.defDateTime, value.buyerNif])).digest('hex');
}

/** The legal mention printed on an invoice. */
export function invoiceMention(enabled: boolean, normalized: boolean) {
  if (!enabled) return null;
  return normalized ? 'Facture normalisée' : 'Facture non normalisée — document provisoire, à normaliser sur le dispositif fiscal';
}
