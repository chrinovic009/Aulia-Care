/**
 * Microbiology rules (pure, tested): susceptibility entries, multi-resistant
 * organism detection, significance of urine cultures, local resistance rates.
 * The S/I/R reading is the laboratory's (against its CA-SFM/EUCAST reference);
 * the server checks consistency and flags multi-resistant bacteria.
 */
export type Sir = 'S' | 'I' | 'R';
export type Susceptibility = { antibiotic: string; method: 'DISQUE' | 'CMI' | 'AUTOMATE'; value: number | null; sir: Sir };

export const ANTIBIOTICS = [
  'Amoxicilline', 'Amoxicilline-acide clavulanique', 'Oxacilline', 'Céfoxitine', 'Ceftriaxone', 'Céfotaxime', 'Ceftazidime', 'Céfépime', 'Imipénème', 'Méropénème', 'Ertapénème',
  'Gentamicine', 'Amikacine', 'Ciprofloxacine', 'Lévofloxacine', 'Cotrimoxazole', 'Nitrofurantoïne', 'Fosfomycine', 'Vancomycine', 'Érythromycine', 'Clindamycine',
  'Doxycycline', 'Chloramphénicol', 'Pipéracilline-tazobactam', 'Colistine', 'Linézolide', 'Rifampicine',
] as const;

const ENTEROBACTERALES = ['escherichia', 'klebsiella', 'enterobacter', 'proteus', 'citrobacter', 'serratia', 'salmonella', 'shigella', 'morganella', 'providencia'];

export function normaliseSusceptibility(rows: unknown[]): Susceptibility[] {
  if (!Array.isArray(rows) || !rows.length) throw new Error('Antibiogramme vide.');
  const seen = new Set<string>();
  return rows.map((raw) => {
    const row = raw as Record<string, unknown>;
    const antibiotic = String(row.antibiotic ?? '').trim();
    if (!antibiotic) throw new Error('Antibiotique manquant.');
    if (seen.has(antibiotic.toLowerCase())) throw new Error(`${antibiotic} saisi deux fois.`);
    seen.add(antibiotic.toLowerCase());
    const sir = String(row.sir ?? '').toUpperCase();
    if (!['S', 'I', 'R'].includes(sir)) throw new Error(`${antibiotic} : interprétation S, I ou R.`);
    const method = ['DISQUE', 'CMI', 'AUTOMATE'].includes(String(row.method)) ? (String(row.method) as Susceptibility['method']) : 'DISQUE';
    const value = row.value === undefined || row.value === null || row.value === '' ? null : Number(row.value);
    if (value !== null && (!Number.isFinite(value) || value < 0 || (method === 'DISQUE' && value > 60))) throw new Error(`${antibiotic} : valeur mesurée invalide.`);
    return { antibiotic, method, value, sir: sir as Sir };
  });
}

/** Multi-resistant organism flags: MRSA, ESBL suspected, carbapenem resistance, VRE. */
export function resistanceFlags(organism: string, rows: Susceptibility[]) {
  const name = organism.toLowerCase();
  const resistant = (...drugs: string[]) => rows.some((row) => row.sir === 'R' && drugs.some((drug) => row.antibiotic.toLowerCase() === drug.toLowerCase()));
  const flags: string[] = [];
  if (name.includes('staphylococcus aureus') && resistant('Oxacilline', 'Céfoxitine')) flags.push('SARM');
  const entero = ENTEROBACTERALES.some((genus) => name.includes(genus));
  if (entero && resistant('Ceftriaxone', 'Céfotaxime', 'Ceftazidime')) flags.push('BLSE_SUSPECTEE');
  if ((entero || name.includes('pseudomonas') || name.includes('acinetobacter')) && resistant('Imipénème', 'Méropénème', 'Ertapénème')) flags.push('RESISTANCE_CARBAPENEMES');
  if (name.includes('enterococcus') && resistant('Vancomycine')) flags.push('ERV');
  return flags;
}

/** Urine culture significance: bacteriuria ≥ 10^3 to 10^5 CFU/mL depending on the organism (simplified: ≥ 10^3 for E. coli, ≥ 10^5 otherwise). */
export function urineSignificant(organism: string, cfuPerMl: number | null) {
  if (cfuPerMl === null) return null;
  return organism.toLowerCase().includes('escherichia') ? cfuPerMl >= 1e3 : cfuPerMl >= 1e5;
}

/** Local resistance rate per organism × antibiotic (first isolate per patient). */
export function resistanceRates(isolates: Array<{ patientId: string; organism: string; susceptibility: Susceptibility[] }>) {
  const firstPerPatient = new Map<string, (typeof isolates)[number]>();
  for (const isolate of isolates) { const key = `${isolate.patientId}|${isolate.organism.toLowerCase()}`; if (!firstPerPatient.has(key)) firstPerPatient.set(key, isolate); }
  const table = new Map<string, { organism: string; antibiotic: string; tested: number; resistant: number }>();
  for (const isolate of firstPerPatient.values()) for (const row of isolate.susceptibility) {
    const key = `${isolate.organism}|${row.antibiotic}`;
    const entry = table.get(key) ?? { organism: isolate.organism, antibiotic: row.antibiotic, tested: 0, resistant: 0 };
    entry.tested += 1; if (row.sir !== 'S') entry.resistant += 1;
    table.set(key, entry);
  }
  return [...table.values()].map((row) => ({ ...row, rate: Math.round((row.resistant / row.tested) * 100) })).sort((a, b) => a.organism.localeCompare(b.organism) || b.rate - a.rate);
}
