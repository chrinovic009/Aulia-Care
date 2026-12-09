import { createHash } from 'node:crypto';

/**
 * Inpatient physician follow-up and discharge rules (pure, tested).
 *
 * A stay is followed by dated physician notes (daily visit, on-call note,
 * specialist opinion), never rewritten: a correction is an addendum. The
 * discharge mode decides which signed documents must exist before the bed
 * is released, so an alternate client cannot discharge without them.
 */

export const NOTE_KINDS = {
  VISITE: 'Visite quotidienne',
  GARDE: 'Note de garde',
  AVIS_SPECIALISTE: 'Avis spécialisé',
  ADDENDUM: 'Addendum (correction)',
} as const;
export type NoteKind = keyof typeof NOTE_KINDS;

/** Clinical professions that write in the inpatient record. */
export const NOTE_AUTHOR_ROLES = ['PHYSICIAN', 'SURGEON', 'ANESTHESIOLOGIST', 'MIDWIFE', 'MEDICAL_DIRECTOR'] as const;

export const DISCHARGE_MODES = {
  DOMICILE: 'Retour à domicile',
  TRANSFERT_EXTERNE: 'Transfert vers un autre établissement',
  CONTRE_AVIS: 'Sortie contre avis médical',
  DECES: 'Décès',
  EVASION: 'Évasion / sortie sans autorisation',
} as const;
export type DischargeMode = keyof typeof DISCHARGE_MODES;
export const isDischargeMode = (value: unknown): value is DischargeMode => typeof value === 'string' && value in DISCHARGE_MODES;

const MAX = 8000;
const clean = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim().slice(0, MAX) : null);

export type NoteInput = { kind?: unknown; evolution?: unknown; examination?: unknown; assessment?: unknown; plan?: unknown; correctsId?: unknown };
export type ValidNote = { kind: NoteKind; evolution: string | null; examination: string | null; assessment: string; plan: string; correctsId: string | null };

/** Normalised note; throws a French message when it is not usable. */
export function validateNote(input: NoteInput): ValidNote {
  const kind = typeof input.kind === 'string' && input.kind in NOTE_KINDS ? (input.kind as NoteKind) : 'VISITE';
  const assessment = clean(input.assessment);
  const plan = clean(input.plan);
  if (!assessment || assessment.length < 3) throw new Error('La synthèse (diagnostic retenu, état du patient) est obligatoire.');
  if (!plan || plan.length < 3) throw new Error('La conduite à tenir est obligatoire (même « poursuivre le traitement »).');
  const correctsId = clean(input.correctsId);
  if (kind === 'ADDENDUM' && !correctsId) throw new Error('Un addendum précise la note qu’il corrige.');
  if (kind !== 'ADDENDUM' && correctsId) throw new Error('Seul un addendum corrige une note existante.');
  return { kind, evolution: clean(input.evolution), examination: clean(input.examination), assessment, plan, correctsId };
}

/** Fingerprint of a written note: a later alteration of the archive is detectable. */
export function noteHash(note: ValidNote & { hospitalizationId: string; authorId: string; writtenAt: string }) {
  return createHash('sha256')
    .update(JSON.stringify([note.hospitalizationId, note.authorId, note.writtenAt, note.kind, note.evolution, note.examination, note.assessment, note.plan, note.correctsId]))
    .digest('hex');
}

export type DischargeContext = {
  /** Kinds of signed (not cancelled) documents linked to this stay or signed during it. */
  signedKinds: ReadonlySet<string>;
  /** The physician attests there is no treatment to continue after discharge. */
  noDischargeTreatment: boolean;
  /** A death record exists for the patient. */
  deathRecorded: boolean;
  /** Null when only the documents are checked (readiness screen). */
  reason: string | null;
};

/** What still prevents this discharge, in the physician's words (empty: allowed). */
export function dischargeBlockers(mode: DischargeMode, context: DischargeContext): string[] {
  const missing: string[] = [];
  const has = (kind: string) => context.signedKinds.has(kind);
  if (context.reason !== null && context.reason.trim().length < 3) missing.push('Motif ou résumé de sortie');
  switch (mode) {
    case 'DOMICILE':
      if (!has('CR_SORTIE')) missing.push('Compte rendu d’hospitalisation signé');
      if (!has('ORDONNANCE_SORTIE') && !context.noDischargeTreatment) missing.push('Ordonnance de sortie signée (ou attester qu’aucun traitement n’est à poursuivre)');
      break;
    case 'TRANSFERT_EXTERNE':
      if (!has('CR_SORTIE')) missing.push('Compte rendu d’hospitalisation signé');
      if (!has('LETTRE_LIAISON')) missing.push('Lettre de liaison pour l’établissement d’accueil');
      break;
    case 'CONTRE_AVIS':
      if (!has('DECHARGE_CONTRE_AVIS')) missing.push('Décharge de sortie contre avis médical signée (ou refus de signer constaté par deux témoins)');
      break;
    case 'DECES':
      if (!context.deathRecorded) missing.push('Déclaration du décès (morgue / registre des décès)');
      break;
    case 'EVASION':
      if (context.reason !== null && context.reason.trim().length < 15) missing.push('Circonstances de l’évasion (heure constatée, recherches, famille prévenue)');
      break;
  }
  return missing;
}

/** Stays whose physician has not written a visit or on-call note since the start of the clinic day. */
export function visitDue(lastNoteAt: Date | null, dayStart: Date, admittedAt: Date) {
  if (lastNoteAt && lastNoteAt >= dayStart) return false;
  // A patient admitted this morning is seen at admission: the visit is due from the next day.
  return admittedAt < dayStart || Boolean(lastNoteAt);
}
