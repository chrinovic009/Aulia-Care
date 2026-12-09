/** Patient safety and experience (pure, tested): adverse events, complaints, satisfaction. */

export const EVENT_TYPES: Record<string, string> = {
  CHUTE: 'Chute', ERREUR_MEDICAMENTEUSE: 'Erreur médicamenteuse', ERREUR_IDENTITE: 'Erreur d’identification du patient', INFECTION: 'Infection associée aux soins',
  ESCARRE: 'Escarre acquise', TRANSFUSION: 'Incident transfusionnel', MATERIEL: 'Défaillance de matériel', CHIRURGIE: 'Événement au bloc', RETARD_PRISE_EN_CHARGE: 'Retard de prise en charge',
  AGRESSION: 'Violence ou agression', FUGUE: 'Fugue / sortie non autorisée', AUTRE: 'Autre',
};
/** Severity scale (1 bénin → 5 catastrophique, décès). */
export const SEVERITIES: Record<number, string> = { 1: 'Mineur (sans conséquence)', 2: 'Significatif (soins supplémentaires)', 3: 'Majeur (prolongation du séjour, séquelle temporaire)', 4: 'Critique (séquelle durable, réanimation)', 5: 'Catastrophique (décès)' };

/** Serious adverse events (gravité ≥ 4) need a root-cause analysis (revue de morbi-mortalité) within 30 days and a report to the direction within 48 h. */
export function eventDeadlines(severity: number, reportedAt: Date) {
  const serious = severity >= 4;
  return {
    serious,
    directionNoticeBy: serious ? new Date(reportedAt.getTime() + 48 * 3_600_000) : null,
    analysisBy: new Date(reportedAt.getTime() + (serious ? 30 : 60) * 86_400_000),
  };
}

/** Allowed status transitions of an adverse event. */
const EVENT_FLOW: Record<string, string[]> = { DECLARE: ['EN_ANALYSE', 'CLOS'], EN_ANALYSE: ['ACTIONS_EN_COURS', 'CLOS'], ACTIONS_EN_COURS: ['CLOS'], CLOS: [] };
export const canMoveEvent = (from: string, to: string) => (EVENT_FLOW[from] ?? []).includes(to);

/** A complaint is acknowledged within 2 working days and answered within 15 days. */
export function complaintDeadlines(receivedAt: Date) {
  return { acknowledgeBy: addWorkingDays(receivedAt, 2), answerBy: new Date(receivedAt.getTime() + 15 * 86_400_000) };
}
export function addWorkingDays(from: Date, days: number) {
  const date = new Date(from.getTime());
  let left = days;
  while (left > 0) { date.setUTCDate(date.getUTCDate() + 1); const d = date.getUTCDay(); if (d !== 0 && d !== 6) left -= 1; }
  return date;
}

/** Satisfaction questions (1-5) and the recommendation question (0-10). */
export const SATISFACTION_ITEMS: Record<string, string> = {
  accueil: 'Accueil', attente: 'Temps d’attente', information: 'Information reçue', soins: 'Qualité des soins', respect: 'Respect et confidentialité',
  proprete: 'Propreté', repas: 'Repas (si hospitalisé)', cout: 'Clarté des coûts',
};

/** Net promoter score: % promoters (9-10) − % detractors (0-6). */
export function netPromoterScore(scores: number[]) {
  if (!scores.length) return null;
  const promoters = scores.filter((s) => s >= 9).length; const detractors = scores.filter((s) => s <= 6).length;
  return Math.round(((promoters - detractors) / scores.length) * 100);
}

/** Validates a satisfaction answer: items 1-5 (missing allowed), recommendation 0-10 required. */
export function validateSurvey(answers: Record<string, unknown>, recommendation: unknown) {
  const items: Record<string, number> = {};
  for (const key of Object.keys(SATISFACTION_ITEMS)) {
    const value = answers?.[key];
    if (value === undefined || value === null || value === '') continue;
    const n = Number(value);
    if (!Number.isInteger(n) || n < 1 || n > 5) throw new Error(`${SATISFACTION_ITEMS[key]} : note de 1 à 5.`);
    items[key] = n;
  }
  const nps = Number(recommendation);
  if (!Number.isInteger(nps) || nps < 0 || nps > 10) throw new Error('Recommandation : note de 0 à 10.');
  if (!Object.keys(items).length) throw new Error('Au moins une question notée.');
  return { items, recommendation: nps };
}
