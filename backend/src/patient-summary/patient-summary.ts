/** One measure of the summary, always dated: an old value is never shown as the current state. */
export type MeasurePoint = { value: string; at: Date; source: string };
export type Measure = { key: string; label: string; unit: string; latest: MeasurePoint; previous: MeasurePoint | null; stale: boolean; trend: 'UP' | 'DOWN' | 'STABLE' | null };

export const MEASURES: Record<string, { label: string; unit: string; tolerance: number; nursingKeys: string[]; vitalType?: string }> = {
  temperature: { label: 'Température', unit: '°C', tolerance: 0.3, nursingKeys: ['temperature'], vitalType: 'TEMPERATURE' },
  systolic: { label: 'Tension systolique', unit: 'mmHg', tolerance: 10, nursingKeys: ['systolic'], vitalType: 'BLOOD_PRESSURE' },
  heartRate: { label: 'Pouls', unit: 'bpm', tolerance: 10, nursingKeys: ['heartRate', 'pulse'], vitalType: 'HEART_RATE' },
  respiratoryRate: { label: 'Fréquence respiratoire', unit: '/min', tolerance: 3, nursingKeys: ['respiratoryRate'], vitalType: 'RESPIRATORY_RATE' },
  spo2: { label: 'Saturation', unit: '%', tolerance: 2, nursingKeys: ['spo2'], vitalType: 'OXYGEN_SATURATION' },
  glycemia: { label: 'Glycémie', unit: 'g/L', tolerance: 0.2, nursingKeys: ['glycemia'], vitalType: 'BLOOD_GLUCOSE' },
  painScore: { label: 'Douleur', unit: '/10', tolerance: 1, nursingKeys: ['painScore', 'pain'] },
  weight: { label: 'Poids', unit: 'kg', tolerance: 0.5, nursingKeys: ['weight'], vitalType: 'WEIGHT' },
};

const STALE_MS = 24 * 3_600_000;
const numeric = (value: string) => {
  const parsed = Number(String(value).replace(',', '.').split('/')[0]);
  return Number.isFinite(parsed) ? parsed : null;
};

/** Latest and previous value of each measure, from every dated source, with a trend. */
export function buildMeasures(points: Array<{ key: string; value: string; at: Date; source: string }>, now = new Date()): Measure[] {
  const result: Measure[] = [];
  for (const [key, definition] of Object.entries(MEASURES)) {
    const own = points.filter((point) => point.key === key && String(point.value).trim() !== '').sort((a, b) => b.at.getTime() - a.at.getTime());
    if (!own.length) continue;
    const [latest, previous] = own;
    const a = numeric(latest.value);
    const b = previous ? numeric(previous.value) : null;
    const trend = a === null || b === null ? null : Math.abs(a - b) < definition.tolerance ? 'STABLE' : a > b ? 'UP' : 'DOWN';
    result.push({ key, label: definition.label, unit: definition.unit, latest: { value: String(latest.value), at: latest.at, source: latest.source }, previous: previous ? { value: String(previous.value), at: previous.at, source: previous.source } : null, stale: now.getTime() - latest.at.getTime() > STALE_MS, trend });
  }
  return result;
}

/** Points carried by nursing gestures (their values are keyed by the catalogue). */
export function nursingPoints(acts: Array<{ values: unknown; performedAt: Date; actCode: string }>) {
  const points: Array<{ key: string; value: string; at: Date; source: string }> = [];
  for (const act of acts) {
    const values = (act.values ?? {}) as Record<string, unknown>;
    for (const [key, definition] of Object.entries(MEASURES)) {
      const raw = definition.nursingKeys.map((name) => values[name]).find((value) => value !== undefined && value !== null && value !== '');
      if (raw !== undefined) points.push({ key, value: String(raw), at: act.performedAt, source: `Geste infirmier ${act.actCode}` });
    }
  }
  return points;
}
