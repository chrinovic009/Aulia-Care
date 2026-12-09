import { useState } from "react";
import { AlertTriangle, ChevronDown, Clock3 } from "lucide-react";
import type { ActDefinition, NursingActView } from "../../../api/nursing";
import { displayValue, formatDateTime, timeAgo } from "./nursingTheme";
import { tx, txn } from "../../../i18n";

export function ActEntry({ entry, act, showAct = false }: { entry: NursingActView; act?: ActDefinition; showAct?: boolean }) {
  const [open, setOpen] = useState(false);
  const fields = Object.entries(entry.values).filter(([key]) => key !== "notes");
  const notes = typeof entry.values.notes === "string" ? entry.values.notes : null;
  const who = entry.patient?.name ?? entry.subject?.name ?? null;

  return (
    <li className={`rounded-2xl border p-4 transition ${entry.alert ? "border-rose-200 bg-rose-50/60 dark:border-rose-500/30 dark:bg-rose-500/5" : "border-slate-100 bg-white dark:border-slate-800 dark:bg-slate-950/40"}`}>
      <button type="button" onClick={() => setOpen((value) => !value)} className="flex w-full items-start gap-3 text-left" aria-expanded={open}>
        <span className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${entry.alert ? "bg-rose-500" : "bg-emerald-500"}`} />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-baseline gap-x-2">
            <span className="font-semibold text-slate-900 dark:text-white">{showAct ? txn(entry.actLabel) : txn(who) ?? txn(entry.actLabel)}</span>
            {showAct && who && <span className="text-sm text-slate-500 dark:text-slate-400">· {txn(who)}</span>}
            {entry.computed !== null && act?.compute && (
              <span className="rounded-full bg-slate-900/5 px-2 py-0.5 text-xs font-semibold tabular-nums text-slate-700 dark:bg-white/10 dark:text-slate-200">
                {txn(act.compute.label)} : {txn(entry.computed)}{act.compute.unit ? ` ${act.compute.unit}` : ""}
              </span>
            )}
          </span>
          <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1" title={txn(formatDateTime(entry.performedAt))}><Clock3 size={12} />{txn(timeAgo(entry.performedAt))}</span>
            <span>{tx("par")} {entry.mine ? tx("vous") : txn(entry.author.name)}</span>
            {showAct && <span>{txn(entry.serviceLabel)}</span>}
          </span>
          {entry.alert && entry.alertReasons.length > 0 && (
            <span className="mt-2 flex flex-wrap gap-1.5">
              {entry.alertReasons.map((reason) => (
                <span key={reason} className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-xs font-medium text-rose-800 dark:bg-rose-500/20 dark:text-rose-100">
                  <AlertTriangle size={11} />{txn(reason)}
                </span>
              ))}
            </span>
          )}
        </span>
        <ChevronDown size={16} className={`mt-1 shrink-0 text-slate-400 transition ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="mt-3 border-t border-slate-200/70 pt-3 dark:border-slate-700/60">
          {fields.length > 0 && (
            <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
              {fields.map(([key, value]) => (
                <div key={key} className="flex justify-between gap-3">
                  <dt className="text-slate-500 dark:text-slate-400">{txn(act?.fields.find((field) => field.key === key)?.label) ?? txn(key)}</dt>
                  <dd className="text-right font-medium text-slate-800 dark:text-slate-100">{txn(displayValue(act, key, value))}</dd>
                </div>
              ))}
            </dl>
          )}
          {notes && <p className="mt-3 whitespace-pre-line rounded-xl bg-slate-50 p-3 text-sm text-slate-700 dark:bg-slate-900 dark:text-slate-200">{txn(notes)}</p>}
        </div>
      )}
    </li>
  );
}

export default function ActHistory({ entries, act, resolveAct, loading, title = "Derniers gestes", showAct = false, empty = "Aucun geste enregistré pour l’instant." }: {
  entries: NursingActView[];
  act?: ActDefinition;
  /** For a mixed list: finds the definition of each entry's gesture. */
  resolveAct?: (entry: NursingActView) => ActDefinition | undefined;
  loading?: boolean;
  title?: string;
  showAct?: boolean;
  empty?: string;
}) {
  return (
    <section className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm sm:p-6 dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-semibold text-slate-900 dark:text-white">{txn(title)}</h3>
        {entries.length > 0 && <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">{entries.length}</span>}
      </div>
      {loading ? (
        <div className="mt-4 space-y-3">{[0, 1, 2].map((item) => <div key={item} className="h-16 animate-pulse rounded-2xl bg-slate-100 dark:bg-slate-800" />)}</div>
      ) : entries.length === 0 ? (
        <p className="mt-4 rounded-2xl border border-dashed border-slate-200 px-4 py-8 text-center text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">{txn(empty)}</p>
      ) : (
        <ul className="mt-4 space-y-2.5">{entries.map((entry) => <ActEntry key={entry.id} entry={entry} act={act ?? resolveAct?.(entry)} showAct={showAct} />)}</ul>
      )}
    </section>
  );
}
