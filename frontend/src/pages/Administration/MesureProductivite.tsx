import { useCallback, useEffect, useMemo, useState } from "react";
import { Gauge, MousePointerClick, RefreshCw, Timer } from "lucide-react";
import PageBreadcrumb from "../../components/common/PageBreadCrumb";
import PageMeta from "../../components/common/PageMeta";
import { AdminPageShell, Panel, StatCard } from "./adminUi";
import { apiFetch } from "../../config/api";
import { appLocale, tr, tx, txn } from "../../i18n";

type Row = { workflow: string; label: string; week: string; count: number; abandoned: number; medianSeconds: number | null; medianClicks: number | null; medianFields: number | null };
type Summary = { weeks: number; workflows: Record<string, string>; rows: Row[] };

const duration = (seconds: number | null) => (seconds === null ? "—" : seconds >= 60 ? `${Math.floor(seconds / 60)} min ${String(seconds % 60).padStart(2, "0")} s` : `${seconds} s`);
const weekLabel = (iso: string) => `semaine du ${new Date(`${iso}T00:00:00`).toLocaleDateString(appLocale(), { day: "2-digit", month: "short" })}`;

/** Change between the first and the last measured week, in % (negative = faster). */
const trend = (rows: Row[], pick: (row: Row) => number | null) => {
  const measured = rows.filter((row) => pick(row) !== null && row.count >= 3);
  if (measured.length < 2) return null;
  const first = pick(measured[measured.length - 1])!;
  const last = pick(measured[0])!;
  return first > 0 ? Math.round(((last - first) / first) * 100) : null;
};

/**
 * Productivity journal: per workflow and per week, the median time, clicks
 * and typed fields, measured on the real work of the establishment. It holds
 * no clinical data. A gain is only claimed when the weeks after a delivery
 * are compared with the reference weeks before it.
 */
export default function MesureProductivite() {
  const [weeks, setWeeks] = useState(12);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try { setSummary(await apiFetch<Summary>(`/workflow-metrics/summary?weeks=${weeks}`)); setError(null); }
    catch (caught) { setError(caught instanceof Error ? caught.message : "Chargement impossible."); }
  }, [weeks]);
  useEffect(() => { void load(); }, [load]);

  const byWorkflow = useMemo(() => {
    const map = new Map<string, Row[]>();
    for (const row of summary?.rows ?? []) map.set(row.workflow, [...(map.get(row.workflow) ?? []), row]);
    return [...map.entries()];
  }, [summary]);
  const total = (summary?.rows ?? []).reduce((sum, row) => sum + row.count, 0);

  return (
    <AdminPageShell
      title={tx("Mesure de productivité")}
      subtitle={tx("Temps, clics et champs saisis par workflow, semaine par semaine. Aucune donnée clinique n’est mesurée.")}
      actions={<>
        <select value={weeks} onChange={(event) => setWeeks(Number(event.target.value))} className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950">
          {[4, 8, 12, 26, 52].map((value) => <option key={value} value={value}>{txn(value)} {tx("semaines")}</option>)}
        </select>
        <button onClick={() => void load()} className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white"><RefreshCw size={16} /> {tx("Actualiser")}</button>
      </>}
    >
      <PageMeta title={tx("Mesure de productivité | Aulia Care")} description={tx("Journal de mesure des workflows.")} />
      <PageBreadcrumb pageTitle={tx("Mesure de productivité")} />
      {error && <p className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{txn(error)}</p>}
      <div className="grid gap-4 md:grid-cols-3">
        <StatCard icon={<Gauge size={18} />} label={tx("Workflows mesurés")} value={total} tone="blue" hint={tr("sur {0} semaines", summary?.weeks ?? weeks)} />
        <StatCard icon={<Timer size={18} />} label={tx("Types de travail suivis")} value={byWorkflow.length} tone="violet" />
        <StatCard icon={<MousePointerClick size={18} />} label={tx("Abandons")} value={(summary?.rows ?? []).reduce((sum, row) => sum + row.abandoned, 0)} tone="amber" hint={tx("saisies ouvertes puis fermées sans enregistrer")} />
      </div>
      {!byWorkflow.length ? (
        <Panel title={tx("Aucune mesure pour l’instant")}>
          <p className="text-sm text-slate-500">{tx("Les mesures arrivent dès que le personnel utilise les écrans suivis (consultation, gestes infirmiers, dialyse…). Laissez passer au moins deux semaines avant une livraison : c’est la référence à laquelle elle sera comparée.")}</p>
        </Panel>
      ) : byWorkflow.map(([workflow, rows]) => {
        const time = trend(rows, (row) => row.medianSeconds);
        const clicks = trend(rows, (row) => row.medianClicks);
        return (
          <Panel key={workflow} title={txn(rows[0].label)} subtitle={txn([time === null ? "Évolution du temps : pas assez de semaines mesurées (3 saisies minimum par semaine)" : `Temps médian : ${time > 0 ? "+" : ""}${time} % depuis la première semaine mesurée`, clicks === null ? null : `clics : ${clicks > 0 ? "+" : ""}${clicks} %`].filter(Boolean).join(" · "))}>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead className="text-xs uppercase text-slate-500"><tr><th className="py-2">{tx("Semaine")}</th><th>{tx("Enregistrés")}</th><th>{tx("Abandons")}</th><th>{tx("Temps médian")}</th><th>{tx("Clics (médiane)")}</th><th>{tx("Champs saisis (médiane)")}</th></tr></thead>
                <tbody>{rows.map((row) => (
                  <tr key={row.week} className="border-t border-slate-100 dark:border-slate-800">
                    <td className="py-1.5">{txn(weekLabel(row.week))}</td><td>{txn(row.count)}</td><td>{txn(row.abandoned)}</td><td>{txn(duration(row.medianSeconds))}</td><td>{txn(row.medianClicks) ?? "—"}</td><td>{txn(row.medianFields) ?? "—"}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          </Panel>
        );
      })}
    </AdminPageShell>
  );
}
