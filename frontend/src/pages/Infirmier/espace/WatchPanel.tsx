import { useCallback, useEffect, useState } from "react";
import { BellRing, Play, Square, Timer } from "lucide-react";
import { fetchWatches, intervalLabel, ROUND_INTERVALS, startWatch, stopSchedule, WATCHABLE_ACTS, type CareSchedule } from "../../../api/careRounds";
import type { ActDefinition, NursingServiceCode } from "../../../api/nursing";
import type { FamilyTheme } from "./nursingTheme";
import { appLocale, tx, txn } from "../../../i18n";

const time = (value: string | null) => (value ? new Date(value).toLocaleTimeString(appLocale(), { hour: "2-digit", minute: "2-digit" }) : "—");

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
        <p className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white"><Timer size={16} className={theme.accent} /> {tx("Surveillances en cours —")} {txn(act.label)}</p>
        {automatic && <span className="text-xs text-slate-500">{tx("Programmées automatiquement après chaque tri, selon le niveau.")}</span>}
      </div>
      {message && <p className={`mt-2 rounded-lg px-3 py-2 text-xs ${message.error ? "bg-rose-50 text-rose-700" : "bg-emerald-50 text-emerald-800"}`}>{txn(message.text)}</p>}
      <ul className="mt-3 grid gap-2 sm:grid-cols-2">
        {watches.map((item) => {
          const late = item.late > 0;
          return (
            <li key={item.id} className={`rounded-xl border p-3 ${late ? "border-rose-200 bg-rose-50/60 dark:border-rose-500/30 dark:bg-rose-500/5" : "border-slate-200 dark:border-slate-800"}`}>
              <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">{txn(item.patientName)}</p>
              <p className="text-xs text-slate-500">{tx("Toutes les")} {txn(intervalLabel(item.intervalMinutes))} {tx("· prochaine")} {txn(time(item.nextDueAt))}{late ? <span className="ml-1 font-semibold text-rose-600"><BellRing size={11} className="mr-0.5 inline" />{txn(item.late)} {tx("en retard")}</span> : null}</p>
              <div className="mt-2 flex gap-2">
                <button type="button" onClick={() => onPick({ id: item.patientId, name: item.patientName })} className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold text-white ${theme.solid}`}>{tx("Faire maintenant")}</button>
                <button type="button" onClick={() => void run(() => stopSchedule(item.id, "Surveillance terminée"), "Surveillance arrêtée.")} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:text-slate-300"><Square size={11} /> {tx("Arrêter")}</button>
              </div>
            </li>
          );
        })}
        {!watches.length && <li className="text-xs text-slate-500 sm:col-span-2">{tx("Aucune surveillance en cours pour ce geste.")}</li>}
      </ul>
      {!automatic && patient && !watched && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-slate-50 p-3 text-sm dark:bg-slate-950">
          <span>{tx("Surveiller")} <strong>{txn(patient.name) || tx("ce patient")}</strong> {tx("toutes les")}</span>
          <select value={rhythm} onChange={(event) => setRhythm(Number(event.target.value))} className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-sm dark:border-slate-700 dark:bg-slate-900">
            {ROUND_INTERVALS.map(([value, label]) => <option key={value} value={value}>{txn(label)}</option>)}
          </select>
          <button type="button" onClick={() => void run(() => startWatch({ patientId: patient.id, service, actCode: act.code, intervalMinutes: rhythm }), `Surveillance programmée toutes les ${intervalLabel(rhythm)} : chaque échéance apparaît dans les tournées.`)} className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold text-white ${theme.solid}`}><Play size={12} /> {tx("Programmer")}</button>
        </div>
      )}
    </section>
  );
}
