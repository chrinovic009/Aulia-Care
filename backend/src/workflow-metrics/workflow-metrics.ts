/** Workflows measured before / after each delivery (see the productivity review). */
export const MEASURED_WORKFLOWS: Record<string, string> = {
  CONSULTATION: 'Consultation médicale',
  NURSING_ACT: 'Geste ou constantes infirmières',
  CARE_EVENT: 'Saisie dans une unité de soins',
  DIALYSIS_EVENT: 'Saisie de dialyse',
  ANESTHESIA_RECORD: 'Feuille anesthésique',
  OPERATIVE_RECORD: 'Dossier opératoire',
  OBSTETRIC_EVENT: 'Saisie obstétricale',
  PREHOSPITAL_RECORD: 'Dossier préhospitalier',
  HANDOVER: 'Relève',
  PATIENT_LOOKUP: 'Recherche d’un patient',
  ADMISSION: 'Admission à la réception',
};

export type MeasureRow = { workflow: string; startedAt: Date; durationMs: number; clicks: number; fieldsTyped: number; outcome: string };

export function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : Math.round((sorted[middle - 1] + sorted[middle]) / 2);
}

/** Monday (UTC) of the week of a date, as YYYY-MM-DD. */
export function weekOf(date: Date) {
  const day = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
  return day.toISOString().slice(0, 10);
}

/** Medians per workflow and per week; abandoned workflows are counted apart. */
export function summarize(rows: MeasureRow[]) {
  const groups = new Map<string, MeasureRow[]>();
  for (const row of rows) {
    const key = `${row.workflow}|${weekOf(row.startedAt)}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return [...groups.entries()].map(([key, items]) => {
    const [workflow, week] = key.split('|');
    const done = items.filter((item) => item.outcome === 'SAVED');
    return {
      workflow, label: MEASURED_WORKFLOWS[workflow] ?? workflow, week, count: done.length, abandoned: items.length - done.length,
      medianSeconds: median(done.map((item) => Math.round(item.durationMs / 1000))),
      medianClicks: median(done.map((item) => item.clicks)),
      medianFields: median(done.map((item) => item.fieldsTyped)),
    };
  }).sort((a, b) => a.workflow.localeCompare(b.workflow) || b.week.localeCompare(a.week));
}
