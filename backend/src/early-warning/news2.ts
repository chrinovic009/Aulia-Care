/**
 * NEWS2 — National Early Warning Score 2 (Royal College of Physicians, 2017).
 *
 * Pure and exhaustively tested. NEWS2 is validated for adults (16 years and
 * over) who are not pregnant; for children and pregnant women the score is
 * not computed (a paediatric or obstetric chart must be validated locally),
 * and the per-field alerts of the nursing form still apply.
 *
 * SpO2 scale 2 is only for patients with hypercapnic respiratory failure and
 * is a physician's decision recorded on the stay, never a nursing default.
 */

export type Consciousness = 'A' | 'C' | 'V' | 'P' | 'U';
export type News2Input = {
  respiratoryRate?: number | null;
  spo2?: number | null;
  onOxygen?: boolean | null;
  systolic?: number | null;
  heartRate?: number | null;
  consciousness?: Consciousness | string | null;
  temperature?: number | null;
};

export type News2Risk = 'FAIBLE' | 'FAIBLE_ALERTE_ROUGE' | 'MOYEN' | 'ELEVE' | 'INCOMPLET';

export const PARAMETERS = {
  respiratoryRate: 'Fréquence respiratoire',
  spo2: 'Saturation (SpO₂)',
  onOxygen: 'Air ou oxygène',
  systolic: 'Tension systolique',
  heartRate: 'Pouls',
  consciousness: 'Conscience (ACVPU)',
  temperature: 'Température',
} as const;
type Parameter = keyof typeof PARAMETERS;

export const RISK_LABELS: Record<News2Risk, string> = {
  FAIBLE: 'Risque faible',
  FAIBLE_ALERTE_ROUGE: 'Paramètre à 3 : alerte',
  MOYEN: 'Risque moyen : évaluation médicale urgente',
  ELEVE: 'Risque élevé : réponse d’urgence',
  INCOMPLET: 'Score incomplet',
};

export const RESPONSES: Record<News2Risk, string> = {
  FAIBLE: 'Surveillance infirmière habituelle.',
  FAIBLE_ALERTE_ROUGE: 'L’infirmier informe le médecin, qui décide de la conduite à tenir. Constantes au moins toutes les heures.',
  MOYEN: 'Évaluation urgente par le médecin du service. Constantes au moins toutes les heures.',
  ELEVE: 'Réponse d’urgence : médecin du service et médecin de garde immédiatement, envisager la réanimation. Surveillance continue.',
  INCOMPLET: 'Compléter les constantes manquantes pour obtenir le score.',
};

const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null);

export function scoreRespiratoryRate(rr: number) {
  if (rr <= 8) return 3;
  if (rr <= 11) return 1;
  if (rr <= 20) return 0;
  if (rr <= 24) return 2;
  return 3;
}

export function scoreSpo2(spo2: number, onOxygen: boolean, scale2: boolean) {
  if (!scale2) {
    if (spo2 <= 91) return 3;
    if (spo2 <= 93) return 2;
    if (spo2 <= 95) return 1;
    return 0;
  }
  if (spo2 <= 83) return 3;
  if (spo2 <= 85) return 2;
  if (spo2 <= 87) return 1;
  if (spo2 <= 92 || !onOxygen) return 0;
  // Scale 2: high saturations are only penalised under oxygen.
  if (spo2 <= 94) return 1;
  if (spo2 <= 96) return 2;
  return 3;
}

export function scoreSystolic(sbp: number) {
  if (sbp <= 90) return 3;
  if (sbp <= 100) return 2;
  if (sbp <= 110) return 1;
  if (sbp <= 219) return 0;
  return 3;
}

export function scoreHeartRate(hr: number) {
  if (hr <= 40) return 3;
  if (hr <= 50) return 1;
  if (hr <= 90) return 0;
  if (hr <= 110) return 1;
  if (hr <= 130) return 2;
  return 3;
}

export function scoreTemperature(t: number) {
  if (t <= 35.0) return 3;
  if (t <= 36.0) return 1;
  if (t <= 38.0) return 0;
  if (t <= 39.0) return 1;
  return 2;
}

export function scoreConsciousness(level: string) {
  return level === 'A' ? 0 : 3;
}

/** Minimum interval before the next set of observations, in minutes. */
export function monitoringIntervalMinutes(risk: News2Risk, score: number | null) {
  if (risk === 'ELEVE') return 15;
  if (risk === 'MOYEN' || risk === 'FAIBLE_ALERTE_ROUGE') return 60;
  if (risk === 'INCOMPLET') return 60;
  return score === 0 ? 12 * 60 : 4 * 60;
}

export type News2Result = {
  score: number | null;
  partialScore: number;
  complete: boolean;
  missing: string[];
  components: Partial<Record<Parameter, number>>;
  redFlag: boolean;
  risk: News2Risk;
  escalate: boolean;
  onCall: boolean;
  monitoringMinutes: number;
  response: string;
  scale: 1 | 2;
};

/**
 * Computes NEWS2. Missing parameters make the total unknown (`score: null`),
 * but present parameters still count: a single 3 or a partial total of 5
 * already escalates, since the real score can only be higher.
 */
export function computeNews2(input: News2Input, options: { scale2?: boolean } = {}): News2Result {
  const scale2 = Boolean(options.scale2);
  const components: Partial<Record<Parameter, number>> = {};
  const missing: string[] = [];
  const rr = num(input.respiratoryRate);
  const spo2 = num(input.spo2);
  const sbp = num(input.systolic);
  const hr = num(input.heartRate);
  const temp = num(input.temperature);
  const consciousness = typeof input.consciousness === 'string' && ['A', 'C', 'V', 'P', 'U'].includes(input.consciousness) ? input.consciousness : null;
  const onOxygen = typeof input.onOxygen === 'boolean' ? input.onOxygen : null;

  if (rr === null) missing.push(PARAMETERS.respiratoryRate); else components.respiratoryRate = scoreRespiratoryRate(rr);
  if (onOxygen === null) missing.push(PARAMETERS.onOxygen); else components.onOxygen = onOxygen ? 2 : 0;
  if (spo2 === null) missing.push(PARAMETERS.spo2); else components.spo2 = scoreSpo2(spo2, Boolean(onOxygen), scale2);
  if (sbp === null) missing.push(PARAMETERS.systolic); else components.systolic = scoreSystolic(sbp);
  if (hr === null) missing.push(PARAMETERS.heartRate); else components.heartRate = scoreHeartRate(hr);
  if (consciousness === null) missing.push(PARAMETERS.consciousness); else components.consciousness = scoreConsciousness(consciousness);
  if (temp === null) missing.push(PARAMETERS.temperature); else components.temperature = scoreTemperature(temp);

  const values = Object.values(components) as number[];
  const partialScore = values.reduce((sum, value) => sum + value, 0);
  const redFlag = values.some((value) => value === 3);
  const complete = missing.length === 0;
  let risk: News2Risk;
  if (partialScore >= 7) risk = 'ELEVE';
  else if (partialScore >= 5) risk = 'MOYEN';
  else if (redFlag) risk = 'FAIBLE_ALERTE_ROUGE';
  else risk = complete ? 'FAIBLE' : 'INCOMPLET';
  const score = complete ? partialScore : null;
  const escalate = risk === 'ELEVE' || risk === 'MOYEN' || risk === 'FAIBLE_ALERTE_ROUGE';
  return {
    score, partialScore, complete, missing, components, redFlag, risk, escalate,
    onCall: risk === 'ELEVE',
    monitoringMinutes: monitoringIntervalMinutes(risk, score),
    response: RESPONSES[risk],
    scale: scale2 ? 2 : 1,
  };
}

/** Whether NEWS2 applies to this patient; the reason is shown when it does not. */
export function news2Applicability(patient: { dateOfBirth: Date | null; pregnant: boolean }, now: Date): { applicable: boolean; reason: string | null } {
  if (patient.pregnant) return { applicable: false, reason: 'NEWS2 n’est pas validé pendant la grossesse : utiliser une grille obstétricale validée par l’établissement.' };
  if (patient.dateOfBirth) {
    const age = (now.getTime() - patient.dateOfBirth.getTime()) / (365.25 * 86_400_000);
    if (age < 16) return { applicable: false, reason: 'NEWS2 n’est pas validé avant 16 ans : utiliser une grille pédiatrique validée par l’établissement.' };
  }
  return { applicable: true, reason: null };
}

/** Reads the NEWS2 parameters from the values of a nursing vital-signs act. */
export function news2InputFromAct(values: Record<string, unknown>): News2Input {
  const value = (key: string) => (typeof values[key] === 'number' ? (values[key] as number) : null);
  return {
    respiratoryRate: value('respiratoryRate'),
    spo2: value('spo2'),
    onOxygen: typeof values.oxygen === 'boolean' ? values.oxygen : null,
    systolic: value('systolic'),
    heartRate: value('heartRate'),
    consciousness: typeof values.consciousness === 'string' ? values.consciousness : null,
    temperature: value('temperature'),
  };
}

/** A nursing act carries a vital-signs set when it records breathing, saturation and blood pressure. */
export const isVitalSet = (fieldKeys: readonly string[]) => ['respiratoryRate', 'spo2', 'systolic'].every((key) => fieldKeys.includes(key));
