/** SMS / WhatsApp rules (pure, tested): phone numbers, templates, retry delays. */

/** Normalises a Congolese or international number to E.164 (+243…); null when unusable. */
export function normalisePhone(raw: string | null | undefined, defaultCountry = '243') {
  if (!raw) return null;
  let digits = raw.replace(/[^\d+]/g, '');
  if (digits.startsWith('00')) digits = `+${digits.slice(2)}`;
  if (digits.startsWith('+')) return /^\+\d{9,15}$/.test(digits) ? digits : null;
  if (digits.startsWith('0') && digits.length === 10) return `+${defaultCountry}${digits.slice(1)}`;
  if (digits.length === 9) return `+${defaultCountry}${digits}`;
  if (digits.startsWith(defaultCountry) && digits.length === defaultCountry.length + 9) return `+${digits}`;
  return null;
}

export const DEFAULT_REMINDER = 'Bonjour {prenom}, rappel de votre rendez-vous à {etablissement} le {date} à {heure}. En cas d’empêchement, appelez-nous. Répondez STOP pour ne plus recevoir de messages.';

/** Fills a template; unknown placeholders are left out, the message is capped to 2 SMS. */
export function render(template: string, values: Record<string, string>) {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? '').replace(/\s+/g, ' ').trim().slice(0, 306);
}

/** Retry after 5 min, 30 min, then give up. */
export const retryDelayMs = (attempts: number) => (attempts <= 1 ? 5 * 60_000 : attempts === 2 ? 30 * 60_000 : null);
