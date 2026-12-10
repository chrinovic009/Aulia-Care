import { useCallback, useEffect, useState, type ReactNode } from "react";
import { LoaderCircle, RefreshCw } from "lucide-react";
import { ApiError, apiFetch } from "../../../config/api";
import { tx } from "../../../i18n";

export const errorText = (error: unknown) => (error instanceof ApiError && typeof error.body?.message === "string" ? error.body.message : error instanceof Error ? error.message : tx("Action impossible."));

/** Loads one console resource; reload() refreshes after an action. */
export function useConsole<T>(endpoint: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const reload = useCallback(async () => {
    if (!endpoint) return;
    setLoading(true);
    try { setData(await apiFetch<T>(endpoint, undefined, 20000)); setError(null); } catch (cause) { setError(errorText(cause)); } finally { setLoading(false); }
  }, [endpoint]);
  useEffect(() => { void reload(); }, [reload]);
  return { data, error, loading, reload };
}

/** Sends a console action, then reloads; returns the server answer or null on error. */
export function useAction(onDone?: () => void | Promise<void>) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const run = useCallback(async <T,>(endpoint: string, method: string, body?: unknown, success?: string): Promise<T | null> => {
    setBusy(true);
    try {
      const result = await apiFetch<T>(endpoint, { method, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) }, 20000);
      if (success) setMessage({ kind: "ok", text: success });
      await onDone?.();
      return result;
    } catch (cause) {
      setMessage({ kind: "error", text: errorText(cause) });
      return null;
    } finally { setBusy(false); }
  }, [onDone]);
  return { busy, message, setMessage, run };
}

export const money = (amount: number, currency = "USD") => `${new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 }).format(amount)} ${currency}`;
export const day = (value?: string | null) => (value ? new Date(value).toLocaleDateString("fr-FR") : "—");
export const moment = (value?: string | null) => (value ? new Date(value).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" }) : "—");

export const inputClass = "h-10 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-800 outline-none focus:border-brand-500 dark:border-gray-700 dark:bg-gray-900 dark:text-white/90";
export const buttonClass = "inline-flex items-center justify-center gap-2 rounded-lg bg-brand-500 px-4 py-2 text-sm font-medium text-white hover:bg-brand-600 disabled:opacity-50";
export const ghostClass = "inline-flex items-center justify-center gap-2 rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-white/5";

export function Panel({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-white/[0.03]">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-semibold text-gray-800 dark:text-white/90">{tx(title)}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

export function Stat({ label, value, hint, tone = "default" }: { label: string; value: ReactNode; hint?: string; tone?: "default" | "good" | "warn" | "bad" }) {
  const toneClass = { default: "text-gray-800 dark:text-white/90", good: "text-emerald-600", warn: "text-amber-600", bad: "text-red-600" }[tone];
  return (
    <div className="rounded-xl border border-gray-200 p-4 dark:border-gray-800">
      <p className="text-xs text-gray-500 dark:text-gray-400">{tx(label)}</p>
      <p className={`mt-1 text-2xl font-semibold ${toneClass}`}>{value}</p>
      {hint ? <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{tx(hint)}</p> : null}
    </div>
  );
}

const BADGE: Record<string, string> = {
  good: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400",
  warn: "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-400",
  bad: "bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-400",
  info: "bg-gray-100 text-gray-700 dark:bg-white/10 dark:text-gray-300",
};
const TONE_OF: Record<string, keyof typeof BADGE> = {
  ACTIVE: "good", ONLINE: "good", PAID: "good", SUCCEEDED: "good", STABLE: "good", RESOLVED: "good", APPROVED: "good", CLOSED: "good",
  TRIAL: "warn", DEGRADED: "warn", PARTIAL: "warn", ISSUED: "warn", PENDING: "warn", IN_PROGRESS: "warn", ROLLING_OUT: "warn", REQUESTED: "warn", HIGH: "warn", MEDIUM: "warn", WAITING: "warn", OPEN: "warn",
  SUSPENDED: "bad", OFFLINE: "bad", OVERDUE: "bad", FAILED: "bad", EXPIRED: "bad", CRITICAL: "bad", WITHDRAWN: "bad", REJECTED: "bad", NEVER_SEEN: "bad", INACTIVE: "bad",
};
const LABEL: Record<string, string> = {
  ACTIVE: "Actif", ONLINE: "En ligne", PAID: "Payée", SUCCEEDED: "Réussi", STABLE: "Stable", RESOLVED: "Résolu", APPROVED: "Autorisé", CLOSED: "Clos",
  TRIAL: "Essai", DEGRADED: "Dégradé", PARTIAL: "Partielle", ISSUED: "Émise", PENDING: "En attente", IN_PROGRESS: "En cours", ROLLING_OUT: "Déploiement progressif", REQUESTED: "Demandé", WAITING: "En attente client", OPEN: "Ouvert",
  SUSPENDED: "Suspendu", OFFLINE: "Hors ligne", OVERDUE: "En retard", FAILED: "Échec", EXPIRED: "Expiré", WITHDRAWN: "Retirée", REJECTED: "Refusé", NEVER_SEEN: "Jamais vu", INACTIVE: "Révoqué", CANCELLED: "Annulé", ROLLED_BACK: "Annulé (retour)", DRAFT: "Brouillon",
  CRITICAL: "Critique", HIGH: "Élevée", MEDIUM: "Moyenne", LOW: "Faible", NORMAL: "Normale",
};
export const statusLabel = (status: string) => tx(LABEL[status] ?? status);

export function Badge({ status, label }: { status: string; label?: string }) {
  return <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${BADGE[TONE_OF[status] ?? "info"]}`}>{label ?? statusLabel(status)}</span>;
}

export function State({ loading, error, onRetry }: { loading: boolean; error: string | null; onRetry: () => void }) {
  if (loading) return <p className="flex items-center gap-2 text-sm text-gray-500"><LoaderCircle className="h-4 w-4 animate-spin" />{tx("Chargement…")}</p>;
  if (error) return <p className="flex items-center gap-2 text-sm text-red-600">{error}<button type="button" className={ghostClass} onClick={onRetry}><RefreshCw className="h-3 w-3" />{tx("Réessayer")}</button></p>;
  return null;
}

export function Feedback({ message }: { message: { kind: "ok" | "error"; text: string } | null }) {
  if (!message) return null;
  return <p className={`rounded-lg px-3 py-2 text-sm ${message.kind === "ok" ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400" : "bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-400"}`}>{message.text}</p>;
}

export function Table({ head, rows, empty = "Aucune donnée." }: { head: string[]; rows: ReactNode[][]; empty?: string }) {
  if (!rows.length) return <p className="text-sm text-gray-500 dark:text-gray-400">{tx(empty)}</p>;
  return (
    <div className="overflow-x-auto">
      <table className="min-w-full text-left text-sm">
        <thead><tr className="border-b border-gray-200 text-xs uppercase text-gray-500 dark:border-gray-800 dark:text-gray-400">{head.map((cell) => <th key={cell} className="px-3 py-2 font-medium">{tx(cell)}</th>)}</tr></thead>
        <tbody>{rows.map((row, index) => <tr key={index} className="border-b border-gray-100 align-top text-gray-700 last:border-0 dark:border-gray-800 dark:text-gray-300">{row.map((cell, cellIndex) => <td key={cellIndex} className="px-3 py-2">{cell}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

export type ClinicOption = { id: string; name: string; status: string; establishmentType: string; city?: string | null };

/** Establishments of the registry, for selectors. */
export function useClinics() {
  return useConsole<ClinicOption[]>("/platform/provisioning/clinics");
}

export function ClinicSelect({ value, onChange, clinics, allowEmpty }: { value: string; onChange: (id: string) => void; clinics: ClinicOption[]; allowEmpty?: string }) {
  return (
    <select className={inputClass} value={value} onChange={(event) => onChange(event.target.value)}>
      {allowEmpty !== undefined ? <option value="">{tx(allowEmpty)}</option> : <option value="" disabled>{tx("Choisir un établissement")}</option>}
      {clinics.map((clinic) => <option key={clinic.id} value={clinic.id}>{clinic.name}</option>)}
    </select>
  );
}
