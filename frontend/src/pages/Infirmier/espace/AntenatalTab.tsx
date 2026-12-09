import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, ClipboardList, Clock3, HeartHandshake, Loader2, PhoneCall, RefreshCw } from "lucide-react";
import {
  completeAntenatalVisit,
  fetchAntenatalCare,
  fetchAntenatalQueue,
  formatShortDate,
  type AntenatalCare,
  type AntenatalQueue,
} from "../../../api/antenatal";
import type { ActDefinition } from "../../../api/nursing";
import AntenatalTimeline from "../../../components/antenatal/AntenatalTimeline";
import ActForm from "./ActForm";
import { type FamilyTheme, timeAgo } from "./nursingTheme";
import { tr, tx, txn } from "../../../i18n";

const card = "rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm sm:p-6 dark:border-slate-800 dark:bg-slate-900";

/**
 * Maternity: the CPN queue. The reception sends the woman; the nurse opens her
 * file, sees what this visit requires, records the measures and asks every
 * danger sign. A danger sign means referring her at once.
 */
export default function AntenatalTab({ act, theme }: { act: ActDefinition; theme: FamilyTheme }) {
  const [queue, setQueue] = useState<AntenatalQueue | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [visitId, setVisitId] = useState<string | null>(null);
  const [care, setCare] = useState<AntenatalCare | null>(null);
  const [outcome, setOutcome] = useState<{ name: string | null; dangerSigns: string[]; referred: boolean } | null>(null);

  const load = useCallback(() => fetchAntenatalQueue().then((next) => { setQueue(next); setError(null); }).catch((caught) => setError(caught instanceof Error ? caught.message : "File indisponible.")), []);

  useEffect(() => { void load(); const timer = window.setInterval(load, 30_000); return () => window.clearInterval(timer); }, [load]);

  const open = (nextVisitId: string, careId: string) => {
    setVisitId(nextVisitId);
    setCare(null);
    setOutcome(null);
    fetchAntenatalCare(careId).then(setCare).catch((caught) => setError(caught instanceof Error ? caught.message : "Dossier indisponible."));
  };

  if (visitId && care) {
    const visit = care.visits.find((item) => item.id === visitId);
    return (
      <div className="space-y-6">
        <button type="button" onClick={() => { setVisitId(null); setCare(null); void load(); }} className="text-sm font-semibold text-slate-600 hover:text-slate-900 dark:text-slate-300">{tx("← Retour à la file CPN")}</button>
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <div className="space-y-6">
            <section className={card}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-rose-600 dark:text-rose-300">{tx("CPN")} {txn(visit?.number)}{visit?.slot ? ` · ${visit.slot.label}` : ""}</p>
                  <h2 className="mt-1 text-xl font-semibold text-slate-900 dark:text-white">{txn(care.patient.name)}</h2>
                  <p className="text-sm text-slate-500">{care.patient.age !== null ? tr("{0} ans · ", care.patient.age) : ""}{txn(care.weeks)} {tx("semaines d’aménorrhée")}</p>
                </div>
              </div>
              {care.recommendations.length > 0 && (
                <div className="mt-5 rounded-2xl bg-rose-50/70 p-4 dark:bg-rose-500/10">
                  <p className="flex items-center gap-2 text-sm font-semibold text-rose-900 dark:text-rose-100"><ClipboardList size={16} /> {tx("À faire à cette visite")}</p>
                  <ul className="mt-2 grid gap-1.5 sm:grid-cols-2">
                    {care.recommendations.map((item) => <li key={item} className="flex items-start gap-2 text-sm text-rose-950/80 dark:text-rose-50/90"><CheckCircle2 size={14} className="mt-0.5 shrink-0 text-rose-500" />{txn(item)}</li>)}
                  </ul>
                </div>
              )}
            </section>

            {outcome ? (
              <section className={`${card} ${outcome.referred ? "border-rose-300 bg-rose-50 dark:bg-rose-500/10" : ""}`}>
                {outcome.referred ? (
                  <>
                    <p className="flex items-center gap-2 text-lg font-semibold text-rose-800 dark:text-rose-200"><AlertTriangle size={20} /> {tx("Signe de danger : référer immédiatement")}</p>
                    <p className="mt-2 text-sm text-rose-900/80 dark:text-rose-100/90">{tx("Appelez le médecin ou la sage-femme de garde et ne laissez pas la patiente repartir seule.")}</p>
                    <ul className="mt-3 flex flex-wrap gap-1.5">{outcome.dangerSigns.map((sign) => <li key={sign} className="rounded-full bg-rose-600 px-3 py-1 text-xs font-semibold text-white">{txn(sign)}</li>)}</ul>
                  </>
                ) : (
                  <p className="flex items-center gap-2 text-lg font-semibold text-emerald-800 dark:text-emerald-200"><CheckCircle2 size={20} /> {tx("CPN enregistrée, aucun signe de danger")}</p>
                )}
                <button type="button" onClick={() => { setVisitId(null); setCare(null); void load(); }} className="mt-5 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white dark:bg-white dark:text-slate-900">{tx("Patiente suivante")}</button>
              </section>
            ) : (
              <ActForm service="MATERNITY" act={act} theme={theme} fixedPatient submitLabel={tx("Terminer la CPN")}
                onSubmit={async (values) => {
                  const result = await completeAntenatalVisit(visitId, values);
                  setCare(result.care);
                  setOutcome({ name: result.care.patient.name, dangerSigns: result.dangerSigns, referred: result.referred });
                  return { alert: result.referred, alertReasons: result.dangerSigns, title: result.referred ? "CPN enregistrée — signe de danger" : "CPN enregistrée" };
                }} />
            )}
          </div>
          <section className={card}>
            <h3 className="mb-4 font-semibold text-slate-900 dark:text-white">{tx("Calendrier de la grossesse")}</h3>
            <AntenatalTimeline care={care} />
          </section>
        </div>
      </div>
    );
  }

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
      <section className={card}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-900 dark:text-white"><HeartHandshake size={18} className={theme.accent} /> {tx("File CPN")}</h2>
            <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">{tx("Les femmes envoyées par la réception, dans l’ordre d’arrivée.")}</p>
          </div>
          <button type="button" onClick={() => void load()} className="rounded-xl p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label={tx("Actualiser")}><RefreshCw size={16} /></button>
        </div>
        {error && <p className="mt-4 rounded-2xl bg-rose-50 px-4 py-3 text-sm text-rose-800">{txn(error)}</p>}
        {!queue ? <p className="mt-6 flex items-center gap-2 text-sm text-slate-500"><Loader2 size={14} className="animate-spin" /> {tx("Chargement…")}</p>
          : queue.waiting.length === 0 ? <p className="mt-6 rounded-2xl border border-dashed border-slate-200 px-4 py-10 text-center text-sm text-slate-500 dark:border-slate-700">{tx("Aucune femme en attente de CPN.")}</p>
          : (
            <ul className="mt-5 grid gap-3 md:grid-cols-2">
              {queue.waiting.map((item) => (
                <li key={item.visitId}>
                  <button type="button" onClick={() => open(item.visitId, item.careId)} className="group flex w-full flex-col rounded-2xl border border-slate-200/80 bg-rose-50/30 p-4 text-left transition hover:-translate-y-0.5 hover:border-rose-300 hover:shadow-md dark:border-slate-800 dark:bg-rose-500/5">
                    <span className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900 dark:text-white">{txn(item.patient.name)}</span>
                      <span className="rounded-full bg-rose-600 px-2.5 py-0.5 text-xs font-semibold text-white">{tx("CPN")} {txn(item.number)}</span>
                    </span>
                    <span className="mt-1 text-sm text-slate-600 dark:text-slate-300">{txn(item.weeks)} {tx("SA · accouchement prévu le")} {txn(formatShortDate(item.expectedDeliveryDate))}</span>
                    <span className="mt-2 flex items-center gap-1.5 text-xs text-slate-500"><Clock3 size={12} /> {tx("Arrivée")} {item.arrivedAt ? txn(timeAgo(item.arrivedAt)) : "—"}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
      </section>
      <section className={card}>
        <h3 className="font-semibold text-slate-900 dark:text-white">{tx("Visites manquées")}</h3>
        <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">{tx("À rappeler : leur fenêtre de visite est passée.")}</p>
        {!queue || queue.missed.length === 0 ? <p className="mt-4 text-sm text-slate-500">{tx("Aucune visite manquée.")}</p> : (
          <ul className="mt-4 space-y-2">
            {queue.missed.map((item) => (
              <li key={item.visitId} className="flex items-center justify-between gap-3 rounded-2xl border border-slate-100 p-3 dark:border-slate-800">
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium text-slate-900 dark:text-white">{txn(item.patient.name)} {tx("· CPN")} {txn(item.number)}</span>
                  <span className="block text-xs text-slate-500">{tx("Attendue avant le")} {txn(formatShortDate(item.windowEnd))}</span>
                </span>
                {item.patient.phone && <a href={`tel:${item.patient.phone}`} className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200"><PhoneCall size={13} /> {tx("Appeler")}</a>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
