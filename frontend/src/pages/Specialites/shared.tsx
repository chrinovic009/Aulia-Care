import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import {
  correctCareEvent, fetchMyUnits, fetchWorklist, patientName, recordCareEvent, timeLabel,
  type CareEpisode, type CareEvent, type CareUnitKind, type CareUnitRole, type Worklist,
} from "../../api/careWorkflow";
import { isQueued } from "../../offline/offlineQueue";
import { finishWorkflow, startWorkflow } from "../../config/workflowTimer";
import { Button, Card, Dialog, Empty, Field, inputClass } from "../Unites/ui";
import DictationButton from "../../components/form/DictationButton";
import { appLocale, tr, tx, txn } from "../../i18n";

/* ----- Units of a specialty the connected professional belongs to ------ */

export type UnitWork = Worklist & { unitRole: CareUnitRole };

/** Worklists of every care unit of this kind where the professional is assigned. */
export function useUnitsOfKind(kind: CareUnitKind) {
  const [works, setWorks] = useState<UnitWork[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      const mine = (await fetchMyUnits()).filter((item) => item.careUnit.kind === kind && item.careUnit.active !== false);
      setWorks(await Promise.all(mine.map(async (item) => ({ ...(await fetchWorklist(item.careUnit.id)), unitRole: item.unitRole }))));
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Chargement impossible.");
      setWorks([]);
    }
  }, [kind]);
  useEffect(() => { void load(); const timer = window.setInterval(() => void load(), 60_000); return () => window.clearInterval(timer); }, [load]);
  const episodes = useMemo(() => (works ?? []).flatMap((work) => work.episodes.map((episode) => ({ ...episode, unitId: work.unit.id, unitName: work.unit.name, unitRole: work.unitRole }))), [works]);
  return { works, episodes, error, reload: load };
}
export type UnitEpisode = CareEpisode & { unitId: string; unitName: string; unitRole: CareUnitRole };

export const latest = (episode: UnitEpisode, type: string) => episode.events?.find((event) => event.type === type) ?? null;
export const writableRole = (role: CareUnitRole) => role === "MEMBER" || role === "LEAD";

/* ----- Page frame with tabs kept in the address (?onglet=) -------------- */

export function useTab<T extends string>(tabs: ReadonlyArray<{ id: T }>, fallback: T) {
  const [params, setParams] = useSearchParams();
  const wanted = params.get("onglet") as T | null;
  const tab = wanted && tabs.some((item) => item.id === wanted) ? wanted : fallback;
  const setTab = (next: T) => { const query = new URLSearchParams(params); query.set("onglet", next); setParams(query, { replace: true }); };
  return [tab, setTab] as const;
}

export function SpecialtyShell<T extends string>({ title, subtitle, tabs, tab, setTab, actions, children }: {
  title: string; subtitle: string; tabs: ReadonlyArray<{ id: T; label: string; count?: number }>; tab: T; setTab: (tab: T) => void; actions?: ReactNode; children: ReactNode;
}) {
  return (
    <section className="space-y-4 p-4 sm:p-6">
      <header className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-white/[0.03]">
        <div><h1 className="text-2xl font-bold text-aulia-navy dark:text-white">{txn(title)}</h1><p className="mt-1 max-w-3xl text-sm text-slate-500">{txn(subtitle)}</p></div>
        {txn(actions)}
      </header>
      <nav aria-label={tx("Onglets")} className="-mx-1 overflow-x-auto px-1 [scrollbar-width:none]">
        <div className="flex gap-1.5">
          {tabs.map((item, index) => (
            <button key={item.id} type="button" onClick={() => setTab(item.id)} title={tr("Alt+{0}", index + 1 <= 9 ? index + 1 : 0)}
              className={`whitespace-nowrap rounded-xl px-3 py-2 text-sm font-semibold ${tab === item.id ? "bg-aulia-navy text-white" : "bg-white text-slate-600 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-300"}`}>
              {txn(index + 1)}. {txn(item.label)}{item.count ? <span className="ml-1.5 rounded-full bg-rose-500 px-1.5 text-xs text-white">{txn(item.count)}</span> : null}
            </button>
          ))}
        </div>
      </nav>
      <TabShortcuts tabs={tabs} setTab={setTab} />
      {children}
    </section>
  );
}

/** Alt+1 … Alt+9, Alt+0 for the tenth tab: no mouse needed to change tab. */
function TabShortcuts<T extends string>({ tabs, setTab }: { tabs: ReadonlyArray<{ id: T }>; setTab: (tab: T) => void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!event.altKey || event.ctrlKey || event.metaKey) return;
      const index = event.key === "0" ? 9 : Number(event.key) - 1;
      if (Number.isInteger(index) && index >= 0 && tabs[index]) { event.preventDefault(); setTab(tabs[index].id); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [tabs, setTab]);
  return null;
}

/* ----- Forms ------------------------------------------------------------- */

export type FieldDef = { key: string; label: string; options?: string[]; long?: boolean; type?: "number" | "time" | "checklist" | "date"; items?: string[]; required?: boolean; hint?: string };

export function FormDialog({ title, fields, initial, note, onSubmit, onClose, submitLabel = "Enregistrer", validate }: {
  title: string; fields: FieldDef[]; initial?: Record<string, string>; note?: string; submitLabel?: string;
  onSubmit: (values: Record<string, string>) => Promise<void>; onClose: () => void; validate?: (values: Record<string, string>) => string | null;
}) {
  const [values, setValues] = useState<Record<string, string>>(initial ?? {});
  const [busy, setBusy] = useState(false);
  const set = (key: string, value: string) => setValues((current) => ({ ...current, [key]: value }));
  const missing = fields.filter((field) => field.required && !String(values[field.key] ?? "").trim()).map((field) => field.label);
  const problem = validate?.(values) ?? null;
  return (
    <Dialog title={txn(title)} onClose={onClose} wide>
      <div className="grid gap-3 md:grid-cols-3">
        {fields.map((field) => (
          <div key={field.key} className={field.long || field.type === "checklist" ? "md:col-span-3" : ""}>
            <Field label={`${field.label}${field.required ? " *" : ""}`}>
              {field.type === "checklist" ? (
                <div className="flex flex-wrap gap-2">{(field.items ?? []).map((item) => {
                  const list = (values[field.key] ?? "").split("|").filter(Boolean);
                  const on = list.includes(item);
                  return <label key={item} className={`flex cursor-pointer items-center gap-1.5 rounded-lg border px-2 py-1 text-sm ${on ? "border-aulia-teal bg-aulia-teal/10" : "border-slate-200 dark:border-slate-700"}`}>
                    <input type="checkbox" checked={on} onChange={() => set(field.key, (on ? list.filter((x) => x !== item) : [...list, item]).join("|"))} />{txn(item)}</label>;
                })}</div>
              ) : field.options ? (
                <select className={inputClass} value={values[field.key] ?? ""} onChange={(e) => set(field.key, e.target.value)}><option value="">—</option>{field.options.map((option) => <option key={option}>{txn(option)}</option>)}</select>
              ) : field.long ? (
                <div className="space-y-1"><textarea className={inputClass} rows={3} value={values[field.key] ?? ""} onChange={(e) => set(field.key, e.target.value)} /><div className="flex justify-end"><DictationButton value={values[field.key] ?? ""} onChange={(next) => set(field.key, next)} /></div></div>
              ) : (
                <input className={inputClass} inputMode={field.type === "number" ? "decimal" : undefined} type={field.type === "time" ? "time" : field.type === "date" ? "date" : "text"} value={values[field.key] ?? ""} onChange={(e) => set(field.key, e.target.value)} />
              )}
            </Field>
            {field.hint && <p className="mt-0.5 text-xs text-slate-500">{txn(field.hint)}</p>}
          </div>
        ))}
      </div>
      {note && <p className="mt-2 text-xs text-slate-500">{txn(note)}</p>}
      {(missing.length > 0 || problem) && <p className="mt-2 text-xs text-amber-700">{txn(problem) ?? tr("À compléter : {0}.", missing.join(", "))}</p>}
      <div className="mt-4 flex justify-end gap-2">
        <Button tone="ghost" onClick={onClose}>{tx("Annuler")}</Button>
        <Button disabled={busy || missing.length > 0 || Boolean(problem) || !Object.values(values).some((value) => value.trim())} onClick={() => {
          setBusy(true);
          void onSubmit(Object.fromEntries(Object.entries(values).filter(([, value]) => value.trim()).map(([key, value]) => [key, value.trim()]))).finally(() => setBusy(false));
        }}>{txn(submitLabel)}</Button>
      </div>
    </Dialog>
  );
}

export const summaryOf = (fields: FieldDef[], values: Record<string, string>) =>
  fields.filter((field) => values[field.key]).map((field) => `${field.label} : ${field.type === "checklist" ? values[field.key].split("|").join(", ") : values[field.key]}`).join(" · ");

/** Records a care event on an episode (offline-capable) and measures the workflow. */
export async function recordOn(target: { unitId: string; episodeId?: string; patientId?: string }, type: string, label: string, fields: FieldDef[], values: Record<string, string>, extra?: Record<string, unknown>, workflow = "CARE_EVENT") {
  const saved = await recordCareEvent({ careUnitId: target.unitId, episodeId: target.episodeId, patientId: target.patientId, type, summary: summaryOf(fields, values) || label, payload: { ...values, ...extra } }, label);
  finishWorkflow("SAVED", workflow);
  return isQueued(saved) ? "Hors ligne : saisie gardée sur l’appareil, envoyée au retour du réseau." : `${label} enregistré(e).`;
}

/** Open form state + workflow measure in one hook. */
export function useForm<T>(workflow = "CARE_EVENT") {
  const [form, setForm] = useState<T | null>(null);
  useEffect(() => { if (form) startWorkflow(workflow); else finishWorkflow("CANCELLED", workflow); }, [form, workflow]);
  return [form, setForm] as const;
}

/** A documented correction keeps the original value, its author and the reason (never a silent edit). */
export async function correctEvent(event: CareEvent, reason: string, payload?: Record<string, unknown>, summary?: string) {
  return correctCareEvent(event.id, payload ? { reason, payload, summary } : { reason, retract: true });
}

/* ----- Small pieces ------------------------------------------------------ */

export function CaseRow({ episode, subtitle, actions, onOpen }: { episode: UnitEpisode; subtitle?: ReactNode; actions?: ReactNode; onOpen?: () => void }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3 text-sm dark:border-slate-800">
      <button type="button" className="text-left" onClick={onOpen}>
        <p className="font-semibold">{txn(patientName(episode.patient))} <span className="text-xs font-normal text-slate-500">· {txn(episode.unitName)}</span></p>
        <p className="text-xs text-slate-500">{txn(subtitle) ?? txn(episode.reason) ?? "—"}</p>
      </button>
      {actions && <div className="flex flex-wrap gap-1">{txn(actions)}</div>}
    </li>
  );
}

export function CaseList({ title, episodes, empty, render }: { title: string; episodes: UnitEpisode[]; empty: string; render: (episode: UnitEpisode) => ReactNode }) {
  return <Card title={`${title} (${episodes.length})`}>{episodes.length ? <ul className="space-y-2">{episodes.map(render)}</ul> : <Empty>{txn(empty)}</Empty>}</Card>;
}

export function NoUnit({ kindLabel }: { kindLabel: string }) {
  return <Card title={tx("Aucune unité attribuée")}><p className="text-sm text-slate-600 dark:text-slate-300">{tx("Vous n’êtes affecté(e) à aucune unité «")} {txn(kindLabel)} {tx("». L’administration vous y ajoute dans « Unités de soins » ; vos droits viennent de cette affectation.")}</p></Card>;
}

export const num = (value: unknown) => {
  const text = String(value ?? "").replace(",", ".").replace(/[^\d.-]/g, "");
  const parsed = Number(text);
  return text !== "" && Number.isFinite(parsed) ? parsed : null;
};
export const hhmm = (iso: string) => new Date(iso).toLocaleTimeString(appLocale(), { hour: "2-digit", minute: "2-digit" });
export { timeLabel };

/* ----- Chronological chart (anesthesia sheet, partogram-like curves) ----- */

export type Series = { key: string; label: string; color: string; points: Array<{ at: string; value: number; corrected?: boolean; source?: string }> };
export type Marker = { at: string; label: string; tone?: "drug" | "event" | "alert" };

export function TimeChart({ series, markers = [], height = 260, from, to }: { series: Series[]; markers?: Marker[]; height?: number; from?: string; to?: string }) {
  const all = series.flatMap((item) => item.points);
  if (!all.length && !markers.length) return <Empty>{tx("Aucune donnée pour l’instant.")}</Empty>;
  const times = [...all.map((point) => Date.parse(point.at)), ...markers.map((marker) => Date.parse(marker.at))];
  const start = from ? Date.parse(from) : Math.min(...times);
  const end = Math.max(to ? Date.parse(to) : Math.max(...times), start + 30 * 60_000);
  const values = all.map((point) => point.value);
  const min = Math.min(0, ...values);
  const max = Math.max(200, ...values);
  const width = 900;
  const top = 24;
  const bottom = height - 28;
  const x = (iso: string) => 48 + ((Date.parse(iso) - start) / (end - start)) * (width - 64);
  const y = (value: number) => bottom - ((value - min) / (max - min)) * (bottom - top);
  const ticks = Array.from({ length: 7 }, (_, index) => new Date(start + ((end - start) * index) / 6).toISOString());
  return (
    <figure>
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full" role="img" aria-label={tx("Feuille chronologique")}>
        {[0, 50, 100, 150, 200].filter((tick) => tick >= min && tick <= max).map((tick) => <g key={tick}><line x1={48} x2={width - 16} y1={y(tick)} y2={y(tick)} stroke="currentColor" className="text-slate-200 dark:text-slate-800" /><text x={42} y={y(tick) + 4} textAnchor="end" fontSize={10} fill="currentColor" className="text-slate-500">{txn(tick)}</text></g>)}
        {ticks.map((tick) => <text key={tick} x={x(tick)} y={height - 8} textAnchor="middle" fontSize={10} fill="currentColor" className="text-slate-500">{txn(hhmm(tick))}</text>)}
        {markers.map((marker, index) => (
          <g key={`${marker.at}-${index}`}>
            <line x1={x(marker.at)} x2={x(marker.at)} y1={top - 8} y2={bottom} stroke={marker.tone === "alert" ? "#e11d48" : marker.tone === "drug" ? "#7c3aed" : "#64748b"} strokeDasharray="3 3" />
            <text x={x(marker.at) + 3} y={top - 10 + (index % 2) * 10} fontSize={9} fill={marker.tone === "alert" ? "#e11d48" : marker.tone === "drug" ? "#7c3aed" : "#475569"}>{marker.label.slice(0, 22)}</text>
          </g>
        ))}
        {series.map((item) => (
          <g key={item.key}>
            <polyline fill="none" stroke={item.color} strokeWidth={2} points={[...item.points].sort((a, b) => a.at.localeCompare(b.at)).map((point) => `${x(point.at)},${y(point.value)}`).join(" ")} />
            {item.points.map((point, index) => <circle key={index} cx={x(point.at)} cy={y(point.value)} r={point.corrected ? 4 : 2.5} fill={point.corrected ? "white" : item.color} stroke={item.color}><title>{tr("{0} {1} à {2}{3}{4}", item.label, point.value, hhmm(point.at), point.source === "MONITOR" ? " (moniteur)" : "", point.corrected ? " — corrigé" : "")}</title></circle>)}
          </g>
        ))}
      </svg>
      <figcaption className="flex flex-wrap gap-3 text-xs">{series.map((item) => <span key={item.key} style={{ color: item.color }}>● {txn(item.label)}</span>)}<span className="text-violet-600">{tx("┆ médicaments")}</span><span className="text-slate-500">{tx("┆ événements")}</span><span className="text-slate-500">{tx("○ valeur corrigée")}</span></figcaption>
    </figure>
  );
}
