import { createHash } from 'node:crypto';

/** Medical documents an establishment issues, who may sign them, and what each must contain (pure, tested). */
export const DOCUMENT_KINDS = {
  CERTIFICAT_MEDICAL: { prefix: 'CM', label: 'Certificat médical', roles: ['PHYSICIAN', 'SURGEON', 'ANESTHESIOLOGIST', 'MEDICAL_DIRECTOR'], required: ['constatations', 'conclusion'] },
  ARRET_TRAVAIL: { prefix: 'AT', label: 'Certificat d’arrêt de travail', roles: ['PHYSICIAN', 'SURGEON', 'MEDICAL_DIRECTOR'], required: ['du', 'au', 'motif'] },
  LETTRE_LIAISON: { prefix: 'LL', label: 'Lettre de liaison', roles: ['PHYSICIAN', 'SURGEON', 'ANESTHESIOLOGIST', 'MEDICAL_DIRECTOR', 'MIDWIFE'], required: ['destinataire', 'motif', 'resume'] },
  CR_SORTIE: { prefix: 'CRS', label: 'Compte rendu d’hospitalisation (sortie)', roles: ['PHYSICIAN', 'SURGEON', 'MEDICAL_DIRECTOR'], required: ['hospitalizationId', 'diagnosticPrincipal', 'resume', 'traitementSortie', 'suivi'] },
  DECLARATION_NAISSANCE: { prefix: 'DN', label: 'Déclaration de naissance (état civil)', roles: ['MIDWIFE', 'PHYSICIAN', 'MEDICAL_DIRECTOR'], required: ['nomEnfant', 'sexe', 'dateHeure', 'lieu', 'nomMere'] },
  CONSENTEMENT: { prefix: 'CE', label: 'Consentement éclairé', roles: ['PHYSICIAN', 'SURGEON', 'ANESTHESIOLOGIST', 'MIDWIFE', 'MEDICAL_DIRECTOR'], required: ['acte', 'informationDonnee', 'signataireNom', 'signataireQualite'] },
} as const;
export type DocumentKind = keyof typeof DOCUMENT_KINDS;
export const isDocumentKind = (value: unknown): value is DocumentKind => typeof value === 'string' && value in DOCUMENT_KINDS;

const MAX_SIGNATURE = 300_000;

/** Normalised content of a document; throws a French message when something required is missing or inconsistent. */
export function validateContent(kind: DocumentKind, input: Record<string, unknown>) {
  const content: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(input ?? {})) {
    if (key === 'signature') continue;
    if (typeof value === 'string' && value.trim()) content[key] = value.trim().slice(0, 8000);
    else if (typeof value === 'number' && Number.isFinite(value)) content[key] = value;
    else if (typeof value === 'boolean') content[key] = value;
  }
  const missing = DOCUMENT_KINDS[kind].required.filter((key) => content[key] === undefined || content[key] === '');
  if (missing.length) throw new Error(`Champs requis manquants : ${missing.join(', ')}.`);
  if (kind === 'ARRET_TRAVAIL') {
    const from = new Date(String(content.du)); const to = new Date(String(content.au));
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to < from) throw new Error('Période d’arrêt invalide.');
    const days = Math.round((to.getTime() - from.getTime()) / 86_400_000) + 1;
    if (days > 90) throw new Error('Un arrêt de travail ne dépasse pas 90 jours ; prévoyez une prolongation.');
    content.jours = days;
  }
  if (kind === 'DECLARATION_NAISSANCE' && !['M', 'F'].includes(String(content.sexe))) throw new Error('Sexe de l’enfant : M ou F.');
  if (kind === 'CONSENTEMENT') {
    const signature = input.signature;
    const scanned = content.modeSignature === 'PAPIER';
    if (!scanned && (typeof signature !== 'string' || !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(signature))) throw new Error('Signature du patient (ou de son représentant) requise, ou indiquez un consentement signé sur papier.');
    if (typeof signature === 'string' && signature.length > MAX_SIGNATURE) throw new Error('Image de signature trop volumineuse.');
    if (typeof signature === 'string' && !scanned) content.signature = signature;
    if (content.informationDonnee !== true && content.informationDonnee !== 'true') throw new Error('Le consentement suppose que l’information (bénéfices, risques, alternatives) a été donnée.');
  }
  return content;
}

/** Document number: <prefix>-<year>-<6 digits>. */
export const documentNumber = (kind: DocumentKind, year: number, sequence: number) => `${DOCUMENT_KINDS[kind].prefix}-${year}-${String(sequence).padStart(6, '0')}`;

/** Fingerprint of the signed content: any later alteration of the archive is detectable. */
export const contentHash = (value: { kind: string; number: string; patientId: string; signedAt: string; authorId: string; content: unknown }) =>
  createHash('sha256').update(canonical([value.kind, value.number, value.patientId, value.signedAt, value.authorId, value.content])).digest('hex');

/** JSON with object keys sorted at every level: the database (JSONB) does not keep key order. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value as Record<string, unknown>).sort().map((key) => `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`).join(',')}}`;
  return JSON.stringify(value);
}
