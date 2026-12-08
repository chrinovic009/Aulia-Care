/** Physiological readings a compatible monitor may send, with their plausible ranges. */
export const MONITOR_FIELDS: Record<string, { label: string; min: number; max: number }> = {
  hr: { label: 'FC', min: 20, max: 250 }, sbp: { label: 'PAS', min: 30, max: 260 }, dbp: { label: 'PAD', min: 15, max: 160 },
  spo2: { label: 'SpO₂', min: 50, max: 100 }, rr: { label: 'FR', min: 0, max: 60 }, etco2: { label: 'EtCO₂', min: 0, max: 100 }, temp: { label: 'T°', min: 30, max: 43 },
};

export type MonitorReading = { at: Date; values: Record<string, number> };

/**
 * Keeps only the plausible values of each reading (artefacts out of range are
 * dropped, never stored as true values); a reading without any value is ignored.
 */
export function cleanReadings(raw: unknown, now = new Date()): MonitorReading[] {
  if (!Array.isArray(raw)) return [];
  const readings: MonitorReading[] = [];
  for (const item of raw.slice(0, 120)) {
    const entry = (item ?? {}) as Record<string, unknown>;
    const at = new Date(String(entry.at ?? ''));
    if (Number.isNaN(at.getTime()) || at.getTime() > now.getTime() + 60_000 || now.getTime() - at.getTime() > 24 * 3_600_000) continue;
    const values: Record<string, number> = {};
    for (const [key, range] of Object.entries(MONITOR_FIELDS)) {
      const value = Number(entry[key]);
      if (entry[key] !== undefined && entry[key] !== null && Number.isFinite(value) && value >= range.min && value <= range.max) values[key] = Math.round(value * 10) / 10;
    }
    if (Object.keys(values).length) readings.push({ at, values });
  }
  return readings;
}

export const readingSummary = (values: Record<string, number>) => Object.entries(values).map(([key, value]) => `${MONITOR_FIELDS[key].label} ${value}`).join(' · ');
