import { useEffect, useState } from "react";
import { AlertTriangle, ArrowDown, ArrowRight, ArrowUp, Clock, FlaskConical, Pill, ShieldAlert } from "lucide-react";
import { apiFetch } from "../../config/api";
import { appLocale, tx, txn } from "../../i18n";

type Point = { value: string; at: string; source: string };
type Summary = {
  generatedAt: string;
  allergies: Array<{ substance: string; reaction: string | null; severity: string; at: string }>;
  history: Array<{ kind: string; details: string; at: string }>;
  measures: Array<{ key: string; label: string; unit: string; latest: Point; previous: Point | null; stale: boolean; trend: "UP" | "DOWN" | "STABLE" | null }>;
  treatments: Array<{ name: string; dosage: string; frequency: string; durationDays: number | null; prescribedAt: string }>;
  recentEvents: Array<{ type: string; summary: string; at: string; unit: string | null }>;
  alerts: Array<{ at: string; label: string; source: string }>;
  pendingExams: Array<{ kind: string; label: string; status: string; since: string }>;
};

const when = (iso: string) => new Date(iso).toLocaleString(appLocale(), { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const SEVERITY: Record<string, string> = { SEVERE: "sévère", MODERATE: "modérée", MILD: "légère" };
const TREND = { UP: ArrowUp, DOWN: ArrowDown, STABLE: ArrowRight } as const;

/**
 * Operational memory of the patient, at the top of a record: allergies and
 * risks, last measures with their trend and their date, current treatments,
 * the last 72 hours and the exams still awaited. Everything is dated and
 * sourced; a value older than 24 h is marked as such, never as the current state.
 */
export default function PatientSummaryPanel({ patientId, compact = false }: { patientId: string; compact?: boolean }) {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    setSummary(null); setFailed(false);
    apiFetch<Summary>(`/patient-summary/${encodeURIComponent(patientId)}`, undefined, 10_000, true).then((data) => { if (!cancelled) setSummary(data); }).catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [patientId]);
  if (failed) return null;
  if (!summary) return <div className="h-20 animate-pulse rounded-2xl bg-slate-100 dark:bg-slate-800" aria-label={tx("Chargement de la synthèse")} />;
  const severe = summary.allergies.filter((item) => item.severity === "SEVERE");
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 text-sm dark:border-slate-800 dark:bg-slate-900" aria-label={tx("Synthèse du patient")}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">{tx("Synthèse")}</span>
        {summary.allergies.length ? summary.allergies.map((item) => (
          <span key={item.substance} className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${item.severity === "SEVERE" ? "bg-rose-600 text-white" : "bg-rose-50 text-rose-700"}`}><ShieldAlert size={12} /> {txn(item.substance)}{item.reaction ? ` (${item.reaction})` : ""} · {txn(SEVERITY[item.severity]) ?? txn(item.severity)}</span>
        )) : <span className="text-xs text-slate-500">{tx("Aucune allergie connue documentée")}</span>}
        {summary.alerts.length > 0 && <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800"><AlertTriangle size={12} /> {summary.alerts.length} {tx("alerte(s) sur 72 h")}</span>}
        {severe.length > 0 && <span className="sr-only">{tx("Allergie sévère")}</span>}
      </div>
      {summary.measures.length > 0 && (
        <div className="mt-3 grid gap-2 sm:grid-cols-4 xl:grid-cols-8">
          {summary.measures.map((measure) => {
            const Trend = measure.trend ? TREND[measure.trend] : null;
            return (
              <div key={measure.key} className={`rounded-xl border p-2 ${measure.stale ? "border-dashed border-slate-300 text-slate-400" : "border-slate-200 dark:border-slate-700"}`} title={`${measure.latest.source}${measure.previous ? ` · précédente : ${measure.previous.value} le ${when(measure.previous.at)}` : ""}`}>
                <p className="text-[11px] uppercase text-slate-500">{txn(measure.label)}</p>
                <p className="flex items-center gap-1 font-semibold">{txn(measure.latest.value)} <span className="text-xs font-normal">{txn(measure.unit)}</span>{Trend && <Trend size={13} className="text-slate-500" />}</p>
                <p className="flex items-center gap-1 text-[11px] text-slate-500"><Clock size={10} /> {txn(when(measure.latest.at))}{measure.stale ? tx(" · ancienne") : ""}</p>
              </div>
            );
          })}
        </div>
      )}
      {!compact && (
        <div className="mt-3 grid gap-3 lg:grid-cols-3">
          <div>
            <p className="flex items-center gap-1 text-xs font-semibold uppercase text-slate-500"><Pill size={12} /> {tx("Traitements (30 j)")}</p>
            {summary.treatments.length ? <ul className="mt-1 space-y-0.5">{summary.treatments.slice(0, 8).map((item, index) => <li key={index}>{txn(item.name)} · {txn(item.dosage)} · {txn(item.frequency.toLowerCase().replace(/_/g, " "))} <span className="text-xs text-slate-400">({txn(when(item.prescribedAt))})</span></li>)}</ul> : <p className="mt-1 text-slate-500">{tx("Aucun traitement prescrit récemment.")}</p>}
          </div>
          <div>
            <p className="text-xs font-semibold uppercase text-slate-500">{tx("Dernières 72 h")}</p>
            {summary.recentEvents.length || summary.alerts.length ? <ul className="mt-1 space-y-0.5">
              {summary.alerts.slice(0, 4).map((item, index) => <li key={`a${index}`} className="text-amber-700">{txn(when(item.at))} · {txn(item.label)}</li>)}
              {summary.recentEvents.slice(0, 6).map((item, index) => <li key={index}>{txn(when(item.at))} · {item.summary.slice(0, 90)}{item.unit ? <span className="text-xs text-slate-400"> · {txn(item.unit)}</span> : null}</li>)}
            </ul> : <p className="mt-1 text-slate-500">{tx("Rien de documenté.")}</p>}
          </div>
          <div>
            <p className="flex items-center gap-1 text-xs font-semibold uppercase text-slate-500"><FlaskConical size={12} /> {tx("Examens attendus · antécédents")}</p>
            {summary.pendingExams.length ? <ul className="mt-1 space-y-0.5">{summary.pendingExams.map((item, index) => <li key={index}>{txn(item.kind)} · {txn(item.label)} <span className="text-xs text-slate-400">{tx("depuis le")} {txn(when(item.since))}</span></li>)}</ul> : <p className="mt-1 text-slate-500">{tx("Aucun examen en attente.")}</p>}
            {summary.history.length > 0 && <p className="mt-1 text-xs text-slate-500">{txn(summary.history.slice(0, 4).map((item) => item.details).join(" · "))}</p>}
          </div>
        </div>
      )}
    </section>
  );
}
