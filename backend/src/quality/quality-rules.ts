/**
 * Clinical and safety records with server-side scoring (pure, tested):
 * nursing scales, laboratory quality control (Westgard), surgical counts,
 * sterilization cycles, healthcare-associated infections, medical waste,
 * dialysis safety, imaging dose and diet orders.
 */
export type Evaluated = { data: Record<string, unknown>; score: number | null; level: string | null; alert: boolean; message: string | null };
type Rule = { label: string; roles: string[]; evaluate: (input: Record<string, unknown>, context: { previousValues?: number[] }) => Evaluated };

const num = (input: Record<string, unknown>, key: string, min: number, max: number) => {
  const value = Number(input[key]);
  if (!Number.isFinite(value) || value < min || value > max) throw new Error(`${key} : valeur attendue entre ${min} et ${max}.`);
  return value;
};
const oneOf = <T extends string>(input: Record<string, unknown>, key: string, values: readonly T[]) => {
  const value = String(input[key] ?? '') as T;
  if (!values.includes(value)) throw new Error(`${key} : ${values.join(', ')}.`);
  return value;
};
const str = (input: Record<string, unknown>, key: string, required = true) => {
  const value = typeof input[key] === 'string' ? (input[key] as string).trim().slice(0, 500) : '';
  if (required && !value) throw new Error(`${key} requis.`);
  return value;
};
const CARE = ['NURSE', 'MIDWIFE', 'PHYSICIAN', 'SURGEON', 'ANESTHESIOLOGIST', 'DIALYSIS_STAFF'];

/** Westgard rules on a control value and up to 9 previous values (most recent first). */
export function westgard(value: number, mean: number, sd: number, previous: number[] = []) {
  if (!(sd > 0)) throw new Error('Écart-type de la cible requis.');
  const z = [value, ...previous].map((v) => (v - mean) / sd);
  const violations: string[] = [];
  if (Math.abs(z[0]) > 3) violations.push('1-3s');
  if (z.length >= 2 && ((z[0] > 2 && z[1] > 2) || (z[0] < -2 && z[1] < -2))) violations.push('2-2s');
  if (z.length >= 2 && ((z[0] > 2 && z[1] < -2) || (z[0] < -2 && z[1] > 2))) violations.push('R-4s');
  if (z.length >= 4 && (z.slice(0, 4).every((v) => v > 1) || z.slice(0, 4).every((v) => v < -1))) violations.push('4-1s');
  if (z.length >= 10 && (z.slice(0, 10).every((v) => v > 0) || z.slice(0, 10).every((v) => v < 0))) violations.push('10x');
  const warning = !violations.length && Math.abs(z[0]) > 2;
  return { z: Math.round(z[0] * 100) / 100, violations, warning, accepted: violations.length === 0 };
}

/** Indicative diagnostic reference levels (DLP mGy·cm) for CT. */
export const CT_DRL: Record<string, number> = { CRANE: 1000, THORAX: 400, ABDOMEN_PELVIS: 800, RACHIS_LOMBAIRE: 700 };

export const QUALITY_KINDS: Record<string, Rule> = {
  BRADEN: { label: 'Échelle de Braden (escarres)', roles: CARE, evaluate: (input) => {
    const items = { perception: num(input, 'perception', 1, 4), humidite: num(input, 'humidite', 1, 4), activite: num(input, 'activite', 1, 4), mobilite: num(input, 'mobilite', 1, 4), nutrition: num(input, 'nutrition', 1, 4), friction: num(input, 'friction', 1, 3) };
    const score = Object.values(items).reduce((a, b) => a + b, 0);
    const level = score <= 9 ? 'TRES_ELEVE' : score <= 12 ? 'ELEVE' : score <= 14 ? 'MODERE' : score <= 18 ? 'FAIBLE' : 'AUCUN';
    return { data: items, score, level, alert: score <= 12, message: score <= 12 ? 'Risque d’escarre élevé : matelas adapté, changements de position toutes les 2 à 3 h.' : null };
  } },
  MORSE: { label: 'Échelle de Morse (chutes)', roles: CARE, evaluate: (input) => {
    const items = { antecedentChute: Number(input.antecedentChute) ? 25 : 0, diagnosticSecondaire: Number(input.diagnosticSecondaire) ? 15 : 0, aideMarche: [0, 15, 30][num(input, 'aideMarche', 0, 2)], perfusion: Number(input.perfusion) ? 20 : 0, demarche: [0, 10, 20][num(input, 'demarche', 0, 2)], etatMental: Number(input.etatMental) ? 15 : 0 };
    const score = Object.values(items).reduce((a, b) => a + b, 0);
    const level = score >= 45 ? 'ELEVE' : score >= 25 ? 'MODERE' : 'FAIBLE';
    return { data: items, score, level, alert: score >= 45, message: score >= 45 ? 'Risque de chute élevé : barrières, sonnette à portée, aide au lever.' : null };
  } },
  DOULEUR: { label: 'Évaluation de la douleur (EVA/EN, FLACC pédiatrique)', roles: CARE, evaluate: (input) => {
    const echelle = oneOf(input, 'echelle', ['EVA', 'FLACC'] as const);
    let score: number; let data: Record<string, unknown>;
    if (echelle === 'EVA') { score = num(input, 'valeur', 0, 10); data = { echelle, valeur: score }; } else {
      const items = { visage: num(input, 'visage', 0, 2), jambes: num(input, 'jambes', 0, 2), activite: num(input, 'activite', 0, 2), cris: num(input, 'cris', 0, 2), consolabilite: num(input, 'consolabilite', 0, 2) };
      score = Object.values(items).reduce((a, b) => a + b, 0); data = { echelle, ...items };
    }
    const level = score >= 7 ? 'INTENSE' : score >= 4 ? 'MODEREE' : score >= 1 ? 'LEGERE' : 'ABSENTE';
    return { data, score, level, alert: score >= 4, message: score >= 4 ? 'Douleur ≥ 4 : traitement antalgique et réévaluation dans l’heure.' : null };
  } },
  LAB_QC: { label: 'Contrôle qualité interne (Westgard)', roles: ['LAB_TECHNICIAN', 'LAB_MANAGER'], evaluate: (input, context) => {
    const analyte = str(input, 'analyte'); const niveau = oneOf(input, 'niveau', ['N1', 'N2', 'N3'] as const);
    const valeur = Number(input.valeur); const moyenne = Number(input.moyenne); const ecartType = Number(input.ecartType);
    if (![valeur, moyenne, ecartType].every(Number.isFinite)) throw new Error('Valeur, moyenne et écart-type numériques requis.');
    const result = westgard(valeur, moyenne, ecartType, context.previousValues ?? []);
    return { data: { analyte, niveau, valeur, moyenne, ecartType, lot: str(input, 'lot', false), automate: str(input, 'automate', false), ...result }, score: result.z, level: result.accepted ? (result.warning ? 'AVERTISSEMENT' : 'ACCEPTE') : 'REJETE', alert: !result.accepted, message: result.accepted ? (result.warning ? 'Règle 1-2s : avertissement, vérifiez la série.' : null) : `Série rejetée (${result.violations.join(', ')}) : ne pas valider les résultats patients, corriger puis repasser le contrôle.` };
  } },
  SURGICAL_COUNT: { label: 'Comptage des compresses et instruments', roles: ['NURSE', 'SURGEON', 'ANESTHESIOLOGIST'], evaluate: (input) => {
    const items = Array.isArray(input.items) ? input.items : [];
    if (!items.length) throw new Error('Au moins une catégorie (compresses, aiguilles, instruments) à compter.');
    const rows = items.map((raw) => { const item = raw as Record<string, unknown>; const before = num(item, 'avant', 0, 1000); const added = Number(item.ajoutes ?? 0) || 0; const after = num(item, 'apres', 0, 1000); return { nom: str(item, 'nom'), avant: before, ajoutes: added, apres: after, ecart: after - (before + added) }; });
    const mismatches = rows.filter((row) => row.ecart !== 0);
    const temps = oneOf(input, 'temps', ['AVANT_INCISION', 'AVANT_FERMETURE', 'FIN'] as const);
    return { data: { temps, items: rows, secondCompteur: str(input, 'secondCompteur'), sets: Array.isArray(input.sets) ? (input.sets as unknown[]).map(String).slice(0, 20) : [], cycleSterilisation: str(input, 'cycleSterilisation', false) }, score: mismatches.length, level: mismatches.length ? 'DISCORDANT' : 'CONFORME', alert: mismatches.length > 0, message: mismatches.length ? `Discordance (${mismatches.map((row) => row.nom).join(', ')}) : ne pas fermer, recompter, radiographie si non retrouvé.` : null };
  } },
  STERILIZATION: { label: 'Cycle de stérilisation (traçabilité des sets)', roles: ['NURSE', 'SURGEON'], evaluate: (input) => {
    const sets = Array.isArray(input.sets) ? (input.sets as unknown[]).map((value) => String(value).trim()).filter(Boolean).slice(0, 50) : [];
    if (!sets.length) throw new Error('Listez les sets / boîtes stérilisés.');
    const data = { autoclave: str(input, 'autoclave'), numeroCycle: str(input, 'numeroCycle'), sets, temperature: num(input, 'temperature', 100, 140), dureeMinutes: num(input, 'dureeMinutes', 3, 120), indicateurChimique: Boolean(input.indicateurChimique), bowieDick: input.bowieDick === undefined ? null : Boolean(input.bowieDick), peremption: str(input, 'peremption', false) };
    const ok = data.indicateurChimique && data.bowieDick !== false && data.temperature >= 121;
    return { data, score: null, level: ok ? 'LIBERE' : 'NON_CONFORME', alert: !ok, message: ok ? null : 'Cycle non conforme : sets bloqués, ne pas utiliser, relancer le cycle.' };
  } },
  INFECTION_NOSOCOMIALE: { label: 'Infection associée aux soins', roles: [...CARE, 'LAB_MANAGER', 'MEDICAL_DIRECTOR'], evaluate: (input) => {
    const site = oneOf(input, 'site', ['SITE_OPERATOIRE', 'URINAIRE', 'PNEUMOPATHIE', 'BACTERIEMIE', 'CATHETER', 'AUTRE'] as const);
    const data = { site, germe: str(input, 'germe', false), dateDebut: str(input, 'dateDebut'), apres48h: Boolean(input.apres48h), dispositif: str(input, 'dispositif', false), service: str(input, 'service', false) };
    return { data, score: null, level: data.apres48h ? 'CONFIRMEE' : 'A_CONFIRMER', alert: true, message: 'Signalement à l’équipe d’hygiène : précautions complémentaires et enquête.' };
  } },
  DECHETS: { label: 'Déchets médicaux (pesée et filière)', roles: ['NURSE', 'MIDWIFE', 'LAB_TECHNICIAN', 'LAB_MANAGER', 'PHARMACIST', 'ADMIN', 'SUPER_ADMIN'], evaluate: (input) => {
    const categorie = oneOf(input, 'categorie', ['INFECTIEUX', 'PIQUANTS_COUPANTS', 'ANATOMIQUE', 'PHARMACEUTIQUE', 'CHIMIQUE', 'ORDINAIRE'] as const);
    const poidsKg = num(input, 'poidsKg', 0.01, 5000);
    const filiere = oneOf(input, 'filiere', ['INCINERATION', 'AUTOCLAVE_BROYAGE', 'ENFOUISSEMENT', 'PRESTATAIRE', 'DECHARGE_MUNICIPALE'] as const);
    const wrong = categorie !== 'ORDINAIRE' && filiere === 'DECHARGE_MUNICIPALE';
    return { data: { categorie, poidsKg, filiere, service: str(input, 'service', false), bordereau: str(input, 'bordereau', false) }, score: poidsKg, level: wrong ? 'FILIERE_NON_CONFORME' : 'CONFORME', alert: wrong, message: wrong ? 'Déchet à risque envoyé en décharge municipale : filière non conforme.' : null };
  } },
  DIALYSE_SEROLOGIE: { label: 'Sérologies du patient dialysé (VHB, VHC, VIH)', roles: ['DIALYSIS_STAFF', 'PHYSICIAN', 'LAB_TECHNICIAN', 'LAB_MANAGER'], evaluate: (input) => {
    const values = { agHBs: oneOf(input, 'agHBs', ['POS', 'NEG'] as const), vhc: oneOf(input, 'vhc', ['POS', 'NEG'] as const), vih: oneOf(input, 'vih', ['POS', 'NEG'] as const), antiHBs: input.antiHBs === undefined || input.antiHBs === '' ? null : num(input, 'antiHBs', 0, 100000) };
    const positive = values.agHBs === 'POS' || values.vhc === 'POS' || values.vih === 'POS';
    return { data: values, score: null, level: positive ? 'POSITIF' : 'NEGATIF', alert: positive, message: positive ? 'Sérologie positive : générateur dédié, séance en fin de programme, désinfection renforcée.' : null };
  } },
  DIALYSE_EAU: { label: 'Qualité de l’eau de dialyse', roles: ['DIALYSIS_STAFF', 'LAB_TECHNICIAN', 'LAB_MANAGER'], evaluate: (input) => {
    const data = { chloreTotalMgL: num(input, 'chloreTotalMgL', 0, 10), bacteriesUfcMl: num(input, 'bacteriesUfcMl', 0, 1e6), endotoxinesUiMl: num(input, 'endotoxinesUiMl', 0, 1000), conductiviteUsCm: num(input, 'conductiviteUsCm', 0, 10000), pointPrelevement: str(input, 'pointPrelevement', false) };
    const issues = [data.chloreTotalMgL > 0.1 && 'chlore > 0,1 mg/L', data.bacteriesUfcMl >= 100 && 'bactéries ≥ 100 UFC/mL', data.endotoxinesUiMl >= 0.25 && 'endotoxines ≥ 0,25 UI/mL', data.conductiviteUsCm > 5 && 'conductivité > 5 µS/cm'].filter(Boolean) as string[];
    const warn = !issues.length && data.bacteriesUfcMl >= 50;
    return { data: { ...data, nonConformites: issues }, score: issues.length, level: issues.length ? 'NON_CONFORME' : warn ? 'ALERTE' : 'CONFORME', alert: issues.length > 0, message: issues.length ? `Eau non conforme (${issues.join(', ')}) : suspendre les séances concernées, désinfecter la boucle.` : warn ? 'Seuil d’action bactérien atteint (≥ 50 UFC/mL).' : null };
  } },
  VACCINATION_VHB: { label: 'Vaccination hépatite B (dialyse, personnel)', roles: ['DIALYSIS_STAFF', 'NURSE', 'PHYSICIAN'], evaluate: (input) => {
    const data = { dose: num(input, 'dose', 1, 4), lot: str(input, 'lot', false), antiHBs: input.antiHBs === undefined || input.antiHBs === '' ? null : num(input, 'antiHBs', 0, 100000) };
    const nonResponder = data.antiHBs !== null && data.antiHBs < 10 && data.dose >= 4;
    return { data, score: data.dose, level: nonResponder ? 'NON_REPONDEUR' : data.antiHBs !== null && data.antiHBs >= 10 ? 'PROTEGE' : 'EN_COURS', alert: nonResponder, message: nonResponder ? 'Anti-HBs < 10 UI/L après schéma complet : non répondeur, avis médical.' : null };
  } },
  DOSE_IMAGERIE: { label: 'Dose délivrée en imagerie', roles: ['RADIOLOGY_TECHNICIAN', 'RADIOLOGIST'], evaluate: (input) => {
    const modalite = oneOf(input, 'modalite', ['SCANNER', 'RADIOGRAPHIE', 'MAMMOGRAPHIE', 'FLUOROSCOPIE'] as const);
    const region = str(input, 'region');
    const dlp = input.dlp === undefined || input.dlp === '' ? null : num(input, 'dlp', 0, 100000);
    const pds = input.pds === undefined || input.pds === '' ? null : num(input, 'pds', 0, 100000);
    const drl = modalite === 'SCANNER' ? CT_DRL[region.toUpperCase()] ?? null : null;
    const over = drl !== null && dlp !== null && dlp > drl;
    return { data: { modalite, region, dlp, ctdi: input.ctdi ?? null, pds, examen: str(input, 'examen', false), grossesse: Boolean(input.grossesse) }, score: dlp ?? pds, level: over ? 'AU_DESSUS_NRD' : 'CONFORME', alert: over || Boolean(input.grossesse), message: over ? `DLP ${dlp} > niveau de référence ${drl} mGy·cm : analyser le protocole.` : input.grossesse ? 'Patiente enceinte exposée : tracer la justification et estimer la dose fœtale.' : null };
  } },
  REGIME: { label: 'Prescription de régime alimentaire', roles: ['PHYSICIAN', 'SURGEON', 'NURSE', 'MIDWIFE'], evaluate: (input) => {
    const regime = oneOf(input, 'regime', ['NORMAL', 'DIABETIQUE', 'SANS_SEL', 'HYPOPROTIDIQUE', 'HYPERPROTIDIQUE', 'LIQUIDE', 'MIXE', 'A_JEUN', 'ENTERAL', 'SANS_RESIDU'] as const);
    return { data: { regime, texture: str(input, 'texture', false), consignes: str(input, 'consignes', false), repas: Array.isArray(input.repas) ? (input.repas as unknown[]).map(String).slice(0, 6) : ['PETIT_DEJEUNER', 'DEJEUNER', 'DINER'] }, score: null, level: regime, alert: regime === 'A_JEUN', message: regime === 'A_JEUN' ? 'Patient à jeun : ne pas servir de repas.' : null };
  } },
};
export const isQualityKind = (value: unknown): value is string => typeof value === 'string' && value in QUALITY_KINDS;
