/** SNIS (RDC) / DHIS2 reporting rules — pure and tested. */

export const AGE_BANDS = ['0-11M', '1-4A', '5-14A', '15-24A', '25-49A', '50A+'] as const;
export type AgeBand = (typeof AGE_BANDS)[number];

/** SNIS age band of a patient at a date. */
export function ageBand(dateOfBirth: Date, at: Date): AgeBand {
  let years = at.getUTCFullYear() - dateOfBirth.getUTCFullYear();
  const beforeBirthday = at.getUTCMonth() < dateOfBirth.getUTCMonth() || (at.getUTCMonth() === dateOfBirth.getUTCMonth() && at.getUTCDate() < dateOfBirth.getUTCDate());
  if (beforeBirthday) years -= 1;
  if (years < 1) return '0-11M';
  if (years < 5) return '1-4A';
  if (years < 15) return '5-14A';
  if (years < 25) return '15-24A';
  if (years < 50) return '25-49A';
  return '50A+';
}

export const sexCode = (gender: string | null | undefined) => {
  const g = String(gender ?? '').trim().toUpperCase();
  return g.startsWith('F') ? 'F' : g.startsWith('M') || g.startsWith('H') ? 'M' : 'ND';
};

/** Priority diseases of the SNIS weekly/monthly surveillance, by ICD-10 prefix. */
export const PRIORITY_DISEASES: Array<{ code: string; label: string; icd: string[] }> = [
  { code: 'PALU', label: 'Paludisme', icd: ['B50', 'B51', 'B52', 'B53', 'B54'] },
  { code: 'IRA', label: 'Infections respiratoires aiguës', icd: ['J00', 'J01', 'J02', 'J03', 'J04', 'J05', 'J06', 'J09', 'J10', 'J11', 'J12', 'J13', 'J14', 'J15', 'J16', 'J17', 'J18', 'J20', 'J21', 'J22'] },
  { code: 'DIAR', label: 'Maladies diarrhéiques', icd: ['A02', 'A03', 'A04', 'A05', 'A06', 'A07', 'A08', 'A09'] },
  { code: 'CHOL', label: 'Choléra', icd: ['A00'] },
  { code: 'TB', label: 'Tuberculose', icd: ['A15', 'A16', 'A17', 'A18', 'A19'] },
  { code: 'VIH', label: 'VIH/sida', icd: ['B20', 'B21', 'B22', 'B23', 'B24', 'Z21'] },
  { code: 'ROUG', label: 'Rougeole', icd: ['B05'] },
  { code: 'TYPH', label: 'Fièvre typhoïde', icd: ['A01.0'] },
  { code: 'MALN', label: 'Malnutrition', icd: ['E40', 'E41', 'E42', 'E43', 'E44', 'E45', 'E46'] },
  { code: 'HTA', label: 'Hypertension artérielle', icd: ['I10', 'I11', 'I12', 'I13', 'I15'] },
  { code: 'DIAB', label: 'Diabète', icd: ['E10', 'E11', 'E12', 'E13', 'E14'] },
  { code: 'MENI', label: 'Méningite', icd: ['A39', 'G00', 'G01', 'G02', 'G03'] },
];

/** Priority disease of an ICD-10 code (most specific prefix wins), or null. */
export function priorityDisease(icd: string | null | undefined) {
  const code = String(icd ?? '').trim().toUpperCase();
  if (!code) return null;
  let best: { code: string; length: number } | null = null;
  for (const disease of PRIORITY_DISEASES) for (const prefix of disease.icd) if (code.startsWith(prefix) && (!best || prefix.length > best.length)) best = { code: disease.code, length: prefix.length };
  return best?.code ?? null;
}

export type SnisValue = { code: string; section: string; label: string; value: number };
export type Mapping = Record<string, { dataElement: string; categoryOptionCombo?: string }>;

const csvCell = (value: string | number) => { const text = String(value); return /[",;\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text; };

/** Readable CSV (section, code, label, value). */
export function toReadableCsv(values: SnisValue[], period: string) {
  return ['periode,section,code,indicateur,valeur', ...values.map((row) => [period, row.section, row.code, row.label, row.value].map(csvCell).join(','))].join('\n');
}

/**
 * DHIS2 data value set CSV (dataelement,period,orgunit,categoryoptioncombo,attributeoptioncombo,value).
 * Only mapped codes are exported; the list of unmapped codes is returned so nothing is silently lost.
 */
export function toDhis2Csv(values: SnisValue[], mapping: Mapping, orgUnit: string, period: string) {
  const lines = ['dataelement,period,orgunit,categoryoptioncombo,attributeoptioncombo,value'];
  const unmapped: string[] = [];
  for (const row of values) {
    const target = mapping[row.code];
    if (!target?.dataElement) { unmapped.push(row.code); continue; }
    lines.push([target.dataElement, period, orgUnit, target.categoryOptionCombo ?? '', '', row.value].map(csvCell).join(','));
  }
  return { csv: lines.join('\n'), unmapped };
}
