import { useEffect, useMemo, useState, type ReactNode } from "react";
import { appLocale, tx, txn } from "../../i18n";

export type Tone = "slate" | "blue" | "green" | "amber" | "red" | "violet";

const toneClasses: Record<Tone, string> = {
  slate: "border-slate-200 bg-white text-slate-900 dark:border-slate-800 dark:bg-white/[0.03] dark:text-white",
  blue: "border-blue-100 bg-blue-50 text-blue-800 dark:border-blue-900/50 dark:bg-blue-950/30 dark:text-blue-200",
  green: "border-emerald-100 bg-emerald-50 text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200",
  amber: "border-amber-100 bg-amber-50 text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200",
  red: "border-red-100 bg-red-50 text-red-800 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-200",
  violet: "border-violet-100 bg-violet-50 text-violet-800 dark:border-violet-900/50 dark:bg-violet-950/30 dark:text-violet-200",
};

export function AdminPageShell({
  title,
  subtitle,
  actions,
  welcome,
  children,
}: {
  title: string;
  subtitle: string;
  actions?: ReactNode;
  welcome?: ReactNode;
  children: ReactNode;
}) {
  const TitleTag = welcome ? "h2" : "h1";
  return (
    <div className="min-h-screen bg-slate-50 p-4 dark:bg-slate-950 sm:p-6">
      <div className="mx-auto max-w-[1600px]">
        {welcome ? <div className="mb-6">{txn(welcome)}</div> : null}
        <div className="flex flex-col gap-4 rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-white/[0.03] lg:flex-row lg:items-center lg:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{tx("Administration clinique")}</p>
            <TitleTag className="mt-2 text-2xl font-semibold text-slate-900 dark:text-white">{txn(title)}</TitleTag>
            <p className="mt-1 max-w-2xl text-sm text-slate-500 dark:text-slate-400">{txn(subtitle)}</p>
          </div>
          {actions ? <div className="flex flex-wrap items-center gap-2">{txn(actions)}</div> : null}
        </div>
        <div className="mt-6 space-y-6">{children}</div>
      </div>
    </div>
  );
}

export function StatCard({
  icon,
  label,
  value,
  hint,
  tone = "slate",
}: {
  icon: ReactNode;
  label: string;
  value: ReactNode;
  hint?: string;
  tone?: Tone;
}) {
  return (
    <div className={`rounded-lg border p-4 shadow-sm ${toneClasses[tone]}`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide opacity-70">{txn(label)}</p>
          <p className="mt-2 text-2xl font-semibold">{txn(value)}</p>
          {hint ? <p className="mt-1 text-xs opacity-70">{txn(hint)}</p> : null}
        </div>
        <div className="rounded-lg bg-white/70 p-2 text-current shadow-sm dark:bg-white/10">{txn(icon)}</div>
      </div>
    </div>
  );
}

export function Panel({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <section className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-white/[0.03]">
      <div className="mb-4">
        <h2 className="text-base font-semibold text-slate-900 dark:text-white">{txn(title)}</h2>
        {subtitle ? <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{txn(subtitle)}</p> : null}
      </div>
      {children}
    </section>
  );
}

export function StatusBadge({ label, tone = "slate" }: { label: string; tone?: Tone }) {
  return (
    <span className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-semibold ${toneClasses[tone]}`}>
      {txn(label)}
    </span>
  );
}

export function DataTable({
  headers,
  rows,
  empty = "Aucune donnee disponible.",
  pageSize = 10,
}: {
  headers: string[];
  rows: Array<Array<ReactNode>>;
  empty?: string;
  /** Les grandes listes restent consultables sans alourdir visuellement la page. */
  pageSize?: number;
}) {
  const [page, setPage] = useState(1);
  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedRows = useMemo(
    () => rows.slice((safePage - 1) * pageSize, safePage * pageSize),
    [pageSize, rows, safePage],
  );

  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  return (
    <div>
      {/* Phones and small tablets: each row becomes a card (first column as
          its title, other columns as labelled lines, unlabelled ones as actions). */}
      <div className="space-y-3 md:hidden">
        {rows.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">{txn(empty)}</p>
        ) : paginatedRows.map((row, index) => (
          <div key={index} className="rounded-xl border border-slate-100 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-950">
            <div className="min-w-0 text-sm font-semibold text-slate-900 dark:text-white">{txn(row[0])}</div>
            {row.length > 1 && (
              <dl className="mt-3 space-y-2 border-t border-slate-100 pt-3 text-sm dark:border-slate-800">
                {row.slice(1).map((cell, cellIndex) => headers[cellIndex + 1] ? (
                  <div key={cellIndex} className="flex items-start justify-between gap-4">
                    <dt className="shrink-0 text-xs font-medium uppercase tracking-wide text-slate-400">{txn(headers[cellIndex + 1])}</dt>
                    <dd className="min-w-0 text-right text-slate-700 dark:text-slate-200">{txn(cell)}</dd>
                  </div>
                ) : (
                  <div key={cellIndex} className="flex justify-end pt-1">{txn(cell)}</div>
                ))}
              </dl>
            )}
          </div>
        ))}
      </div>
      <div className="hidden overflow-x-auto rounded-xl border border-slate-100 md:block dark:border-slate-800">
      <table className="w-full min-w-[640px] text-sm">
        <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500 dark:bg-slate-900 dark:text-slate-400">
          <tr>{headers.map((header) => <th key={header} className="px-4 py-3 font-semibold">{txn(header)}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {rows.length === 0 ? (
            <tr>
              <td colSpan={headers.length} className="px-4 py-8 text-center text-slate-500 dark:text-slate-400">{txn(empty)}</td>
            </tr>
          ) : paginatedRows.map((row, index) => (
            <tr key={index} className="transition hover:bg-slate-50/80 dark:hover:bg-white/[0.04]">
              {row.map((cell, cellIndex) => <td key={cellIndex} className="px-4 py-3 align-middle text-slate-700 dark:text-slate-200">{txn(cell)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
      </div>
      {rows.length > pageSize && (
        <div className="mt-3 flex flex-col gap-3 text-sm text-slate-500 sm:flex-row sm:items-center sm:justify-between dark:text-slate-400">
          <p>
            {txn(Math.min((safePage - 1) * pageSize + 1, rows.length))}–{txn(Math.min(safePage * pageSize, rows.length))} {tx("sur")} {rows.length}
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPage((current) => Math.max(1, current - 1))}
              disabled={safePage === 1}
              className="rounded-lg border border-slate-200 px-3 py-1.5 font-medium text-slate-700 transition hover:border-teal-500 hover:text-teal-700 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:border-teal-500 dark:hover:text-teal-300"
            >
              {tx("Précédent")}
            </button>
            <span className="min-w-16 text-center font-medium text-slate-700 dark:text-slate-200">{txn(safePage)} / {txn(totalPages)}</span>
            <button
              type="button"
              onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
              disabled={safePage === totalPages}
              className="rounded-lg border border-slate-200 px-3 py-1.5 font-medium text-slate-700 transition hover:border-teal-500 hover:text-teal-700 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:border-teal-500 dark:hover:text-teal-300"
            >
              {tx("Suivant")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function formatDate(value?: string | null) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleDateString(appLocale(), { day: "2-digit", month: "short", year: "numeric" });
}

export function formatDateTime(value?: string | null) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleString(appLocale(), {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatMoney(value: number | string | null | undefined, currency = "CDF") {
  return `${Number(value || 0).toLocaleString(appLocale())} ${currency}`;
}
