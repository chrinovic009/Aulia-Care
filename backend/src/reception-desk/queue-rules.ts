/** Call tickets: services, labels, order of calling (pure, tested). */
export const QUEUE_SERVICES: Record<string, { prefix: string; label: string }> = {
  ACCUEIL: { prefix: 'A', label: 'Accueil' }, CAISSE: { prefix: 'C', label: 'Caisse' }, CONSULTATION: { prefix: 'M', label: 'Consultation' },
  LABORATOIRE: { prefix: 'L', label: 'Laboratoire' }, IMAGERIE: { prefix: 'R', label: 'Imagerie' }, PHARMACIE: { prefix: 'P', label: 'Pharmacie' }, MATERNITE: { prefix: 'S', label: 'Maternité / CPN' },
};
export const isQueueService = (value: unknown): value is string => typeof value === 'string' && value in QUEUE_SERVICES;
export const ticketLabel = (service: string, number: number) => `${QUEUE_SERVICES[service]?.prefix ?? 'T'}-${String(number).padStart(3, '0')}`;

/** Next ticket to call: priority tickets first (elderly, pregnant, disabled, urgent), then arrival order. */
export function nextTicket<T extends { priority: boolean; number: number; status: string }>(tickets: T[]) {
  return tickets.filter((ticket) => ticket.status === 'WAITING').sort((a, b) => Number(b.priority) - Number(a.priority) || a.number - b.number)[0] ?? null;
}

/** Day of the establishment (YYYY-MM-DD) in its time zone. */
export function localDay(now: Date, timeZone = 'Africa/Lubumbashi') {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** Code 39 pattern (narrow/wide bars) for identification bracelets and tube labels. */
const CODE39: Record<string, string> = {
  '0': 'nnnwwnwnn', '1': 'wnnwnnnnw', '2': 'nnwwnnnnw', '3': 'wnwwnnnnn', '4': 'nnnwwnnnw', '5': 'wnnwwnnnn', '6': 'nnwwwnnnn', '7': 'nnnwnnwnw', '8': 'wnnwnnwnn', '9': 'nnwwnnwnn',
  A: 'wnnnnwnnw', B: 'nnwnnwnnw', C: 'wnwnnwnnn', D: 'nnnnwwnnw', E: 'wnnnwwnnn', F: 'nnwnwwnnn', G: 'nnnnnwwnw', H: 'wnnnnwwnn', I: 'nnwnnwwnn', J: 'nnnnwwwnn',
  K: 'wnnnnnnww', L: 'nnwnnnnww', M: 'wnwnnnnwn', N: 'nnnnwnnww', O: 'wnnnwnnwn', P: 'nnwnwnnwn', Q: 'nnnnnnwww', R: 'wnnnnnwwn', S: 'nnwnnnwwn', T: 'nnnnwnwwn',
  U: 'wwnnnnnnw', V: 'nwwnnnnnw', W: 'wwwnnnnnn', X: 'nwnnwnnnw', Y: 'wwnnwnnnn', Z: 'nwwnwnnnn', '-': 'nwnnnnwnw', '.': 'wwnnnnwnn', ' ': 'nwwnnnwnn', '*': 'nwnnwnwnn',
};
/** Bar widths (in modules) of a Code 39 symbol, starting with a bar, ending with a bar. */
export function code39(value: string) {
  const text = `*${value.toUpperCase().replace(/[^0-9A-Z .-]/g, '')}*`;
  const widths: number[] = [];
  for (const [index, char] of [...text].entries()) {
    for (const part of CODE39[char]) widths.push(part === 'w' ? 3 : 1);
    if (index < text.length - 1) widths.push(1);
  }
  return widths;
}
