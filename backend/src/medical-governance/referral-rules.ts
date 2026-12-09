import { createHash } from 'node:crypto';
import { findSpecialty } from '../reference/medical-specialties';

/**
 * Specialist requests between clinicians of one establishment.
 *
 * AVIS: an opinion; the patient stays with the sender.
 * ORIENTATION: the patient is sent to the recipient, who takes over this
 * problem (his own encounter, his own fee).
 */
export const REFERRAL_KINDS = { AVIS: 'Avis spécialisé', ORIENTATION: 'Orientation (prise en charge par le spécialiste)' } as const;
export type ReferralKind = keyof typeof REFERRAL_KINDS;

/** Professions that send and receive specialist requests. */
export const REFERRAL_PROFESSIONS = ['PHYSICIAN', 'SURGEON', 'ANESTHESIOLOGIST', 'MIDWIFE'] as const;
export type ReferralProfession = (typeof REFERRAL_PROFESSIONS)[number];
export const PROFESSION_LABELS: Record<ReferralProfession, string> = { PHYSICIAN: 'Médecin', SURGEON: 'Chirurgien', ANESTHESIOLOGIST: 'Anesthésiste-réanimateur', MIDWIFE: 'Sage-femme' };

/** Only physicians answer through the consultation module; the others sign their opinion on the request. */
export const CONSULTING_PROFESSIONS: ReferralProfession[] = ['PHYSICIAN'];

export const isReferralProfession = (role: unknown): role is ReferralProfession => typeof role === 'string' && (REFERRAL_PROFESSIONS as readonly string[]).includes(role);
export const isReferralKind = (value: unknown): value is ReferralKind => typeof value === 'string' && value in REFERRAL_KINDS;

/**
 * The specialty a clinician practises, as the canonical label of the
 * reference list. Midwives have no medical specialty: they share the
 * "Maïeutique" label so a request can be addressed to "the midwives".
 */
export const MIDWIFERY = 'Maïeutique (sages-femmes)';
export function practisedSpecialty(user: { primaryRole: string | null; specialty: string | null }): string | null {
  if (user.primaryRole === 'MIDWIFE') return MIDWIFERY;
  return findSpecialty(user.specialty)?.label ?? null;
}
export function canonicalTarget(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  if (value.trim() === MIDWIFERY) return MIDWIFERY;
  return findSpecialty(value)?.label ?? null;
}

const ALLOWED: Record<string, string[]> = { ACCEPT: ['REQUESTED'], REJECT: ['REQUESTED'], CANCEL: ['REQUESTED', 'ACCEPTED'], COMPLETE: ['ACCEPTED'] };
export function decisionAllowed(status: string, action: string) {
  return Boolean(ALLOWED[action]?.includes(status));
}

/**
 * Who may take a request: its named recipient, or — when it is addressed to
 * a specialty — any clinician of a referral profession practising it, except
 * the sender.
 */
export function canTake(
  referral: { recipientId: string | null; targetSpecialty: string | null; senderId: string },
  actor: { id: string; primaryRole: string | null; specialty: string | null },
) {
  if (actor.id === referral.senderId) return false;
  if (referral.recipientId) return referral.recipientId === actor.id;
  return isReferralProfession(actor.primaryRole) && referral.targetSpecialty !== null && practisedSpecialty(actor) === referral.targetSpecialty;
}

/**
 * An urgent request nobody has taken after this delay is escalated to the
 * on-call clinicians. Operational setting, not a clinical rule:
 * REFERRAL_URGENT_ESCALATION_MINUTES (default 30).
 */
export function urgentEscalationMinutes(env: string | undefined = process.env.REFERRAL_URGENT_ESCALATION_MINUTES) {
  const value = Number(env);
  return Number.isFinite(value) && value >= 5 && value <= 24 * 60 ? Math.round(value) : 30;
}
export function escalationDue(referral: { urgency: string; status: string; createdAt: Date; escalatedAt: Date | null }, now: Date, minutes = urgentEscalationMinutes()) {
  return referral.urgency === 'URGENT' && referral.status === 'REQUESTED' && !referral.escalatedAt && now.getTime() - referral.createdAt.getTime() >= minutes * 60_000;
}

/**
 * Unavailability that refuses a request to a named clinician. Leave and
 * departure always do; for an urgent request so does any absence (the
 * specialty pool or the on-call roster is the right channel). A clinician
 * without a staff contract is not judged: availability is unknown.
 */
export function unavailabilityBlocks(reason: string | undefined, urgency: string) {
  if (!reason || reason === 'NOT_STAFF') return false;
  if (reason === 'ON_LEAVE' || reason === 'LEFT') return true;
  return urgency === 'URGENT';
}

/** Fingerprint of an opinion signed on the request itself. */
export function opinionHash(value: { referralId: string; signerId: string; response: string; signedAt: string }) {
  return createHash('sha256').update(JSON.stringify([value.referralId, value.signerId, value.response, value.signedAt])).digest('hex');
}
