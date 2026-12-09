import { useEffect, useState } from "react";
import {
  CheckCircle2, CircleAlert, CopyX, Database, FileWarning, Gauge, Hourglass, KeyRound, Link2Off, LogOut, SearchX,
  ServerCrash, ShieldAlert, TriangleAlert, WifiOff, type LucideIcon,
} from "lucide-react";
import type { ErrorIcon } from "../../config/apiErrorPresentation";
import { tx, txn } from "../../i18n";

export type ActionFeedback = {
  kind: "success" | "error" | "warning";
  title: string;
  message: string;
  /** Kind of problem, shown as an icon so the user recognises it at a glance. */
  icon?: ErrorIcon;
  /** What to do now. */
  hint?: string;
  /** Reference of an unexpected server error, also written in the server log. */
  reference?: string;
};

export const showActionFeedback = (feedback: ActionFeedback) =>
  window.dispatchEvent(new CustomEvent<ActionFeedback>("aulia:action-feedback", { detail: feedback }));

const ICONS: Record<ErrorIcon, LucideIcon> = {
  offline: WifiOff, timeout: Hourglass, form: FileWarning, session: KeyRound, forbidden: ShieldAlert, notFound: SearchX,
  duplicate: CopyX, linked: Link2Off, tooLarge: FileWarning, tooMany: Gauge, database: Database, server: ServerCrash, offDuty: LogOut,
};

const TONE = {
  error: { ring: "bg-red-50 text-red-600 ring-red-100 dark:bg-red-500/10 dark:text-red-300 dark:ring-red-500/20", kicker: "text-red-600" },
  warning: { ring: "bg-amber-50 text-amber-600 ring-amber-100 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-500/20", kicker: "text-amber-600" },
  success: { ring: "bg-teal-50 text-aulia-teal ring-teal-100 dark:bg-teal-500/10 dark:ring-teal-500/20", kicker: "text-aulia-teal" },
};

/** A single, accessible outcome modal for every API failure and opted-in success. */
export function ActionFeedbackProvider({ children }: { children: React.ReactNode }) {
  const [feedback, setFeedback] = useState<ActionFeedback | null>(null);
  useEffect(() => {
    const receive = (event: Event) => setFeedback((event as CustomEvent<ActionFeedback>).detail);
    window.addEventListener("aulia:action-feedback", receive);
    return () => window.removeEventListener("aulia:action-feedback", receive);
  }, []);
  if (!feedback) return <>{children}</>;
  const tone = TONE[feedback.kind];
  const Icon = feedback.icon ? ICONS[feedback.icon] : feedback.kind === "success" ? CheckCircle2 : feedback.kind === "warning" ? TriangleAlert : CircleAlert;
  return (
    <>
      {children}
      <div className="fixed inset-0 z-[1000000] grid place-items-center overflow-y-auto bg-slate-950/60 p-4" role="alertdialog" aria-modal="true" aria-labelledby="aulia-action-feedback-title">
        <section className="w-full max-w-md rounded-2xl border border-aulia-teal/25 bg-white p-5 shadow-2xl dark:bg-slate-950">
          <div className="flex items-start gap-4">
            <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ring-4 ${tone.ring}`}><Icon size={24} strokeWidth={1.9} /></span>
            <div className="min-w-0">
              <p className={`text-xs font-bold uppercase tracking-[.16em] ${tone.kicker}`}>{tx("Aulia Care ·")} {feedback.kind === "error" ? tx("action non effectuée") : feedback.kind === "warning" ? tx("attention") : tx("action réussie")}</p>
              <h2 id="aulia-action-feedback-title" className="mt-1 text-lg font-bold leading-6 text-aulia-navy dark:text-white">{txn(feedback.title)}</h2>
            </div>
          </div>
          <p className="mt-3 text-sm leading-6 text-slate-600 dark:text-slate-300">{txn(feedback.message)}</p>
          {feedback.hint && <p className="mt-3 rounded-xl bg-slate-50 px-3 py-2.5 text-sm leading-6 text-slate-700 dark:bg-slate-900 dark:text-slate-200"><span className="font-semibold">{tx("Que faire :")} </span>{txn(feedback.hint)}</p>}
          {feedback.reference && <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">{tx("Référence de l’erreur :")} <span className="font-mono font-semibold tracking-wider text-slate-700 dark:text-slate-200">{txn(feedback.reference)}</span></p>}
          <button type="button" onClick={() => setFeedback(null)} className="mt-5 w-full rounded-xl bg-aulia-teal px-4 py-2.5 text-sm font-bold text-white hover:bg-[#087c73]">{tx("Compris")}</button>
        </section>
      </div>
    </>
  );
}
