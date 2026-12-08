import { useCallback, useEffect, useState } from "react";
import { BellRing, Play, Square, Timer } from "lucide-react";
import { fetchWatches, intervalLabel, ROUND_INTERVALS, startWatch, stopSchedule, WATCHABLE_ACTS, type CareSchedule } from "../../../api/careRounds";
import type { ActDefinition, NursingServiceCode } from "../../../api/nursing";
import type { FamilyTheme } from "./nursingTheme";

const time = (value: string | null) => (value ? new Date(value).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }) : "—");

/**
 * Watches of one gesture in a service: the patients watched every N minutes
 * (labour every 30 min, post-operative watch every hour…), the next round, and
 * a button to start a watch for the patient just seen. Recording the gesture
 * attests the round; each due round also appears in the nurses' rounds.
 */
export default function WatchPanel({ service, act, theme, patient, onPick }: {
  service: NursingServiceCode;
  act: ActDefinition;
  theme: FamilyTheme;
  patient: { id: string; name: string | null } | null;
  onPick: (patient: { id: string; name: string | null }) => void;
}) {
  const [watches, setWatches] = useState<CareSchedule[]>([]);
  const [rhythm, setRhythm] = useState(WATCHABLE_ACTS[act.code] ?? 60);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const automatic = act.code === "TRIAGE";

  const load = useCallback(() => fetchWatches(service).then((rows) => setWatches(rows.filter((row) => row.actCode === act.code))).catch(() => setWatches([])), [service, act.code]);
  useEffect(() => { void load(); setRhythm(WATCHABLE_ACTS[act.code] ?? 60); }, [load, act.code]);

  const run = async (action: () => Promise<unknown>, success: string) => {
    setMessage(null);
    try { await action(); setMessage({ text: success }); await load(); } catch (error) { setMessage({ text: error instanceof Error ? error.message : "Action impossible.", error: true }); }
  };

  const watched = patient ? watches.some((item) => item.patientId === patient.id) : false;
  return (
    <section className={`rounded-2xl border p-4 ${theme.ring} bg-white dark:bg-slate-900`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white"><Timer size={16} className={theme.accent} /> Surveillances en cours — {act.label}</p>
        {automatic && <span className="text-xs text-slate-500">Programmées automatiquement après chaque tri, selon le niveau.</span>}
      </div>
      {message && <p className={`mt-2 rounded-lg px-3 py-2 text-xs ${message.error ? "bg-rose-50 text-rose-700" : "bg-emerald-50 text-emerald-800"}`}>{message.text}</p>}
      <ul className="mt-3 grid gap-2 sm:grid-cols-2">
        {watches.map((item) => {
          const late = item.late > 0;
          return (
            <li key={item.id} className={`rounded-xl border p-3 ${late ? "border-rose-200 bg-rose-50/60 dark:border-rose-500/30 dark:bg-rose-500/5" : "border-slate-200 dark:border-slate-800"}`}>
              <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">{item.patientName}</p>
              <p className="text-xs text-slate-500">Toutes les {intervalLabel(item.intervalMinutes)} · prochaine {time(item.nextDueAt)}{late ? <span className="ml-1 font-semibold text-rose-600"><BellRing size={11} className="mr-0.5 inline" />{item.late} en retard</span> : null}</p>
              <div className="mt-2 flex gap-2">
                <button type="button" onClick={() => onPick({ id: item.patientId, name: item.patientName })} className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold text-white ${theme.solid}`}>Faire maintenant</button>
                <button type="button" onClick={() => void run(() => stopSchedule(item.id, "Surveillance terminée"), "Surveillance arrêtée.")} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:text-slate-300"><Square size={11} /> Arrêter</button>
              </div>
            </li>
          );
        })}
        {!watches.length && <li className="text-xs text-slate-500 sm:col-span-2">Aucune surveillance en cours pour ce geste.</li>}
      </ul>
      {!automatic && patient && !watched && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-slate-50 p-3 text-sm dark:bg-slate-950">
          <span>Surveiller <strong>{patient.name || "ce patient"}</strong> toutes les</span>
          <select value={rhythm} onChange={(event) => setRhythm(Number(event.target.value))} className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-sm dark:border-slate-700 dark:bg-slate-900">
            {ROUND_INTERVALS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          <button type="button" onClick={() => void run(() => startWatch({ patientId: patient.id, service, actCode: act.code, intervalMinutes: rhythm }), `Surveillance programmée toutes les ${intervalLabel(rhythm)} : chaque échéance apparaît dans les tournées.`)} className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold text-white ${theme.solid}`}><Play size={12} /> Programmer</button>
        </div>
      )}
    </section>
  );
}
