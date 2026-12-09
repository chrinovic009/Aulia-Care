import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Baby, CheckCircle2, HeartHandshake, Loader2, Search, UserRound } from "lucide-react";
import PageMeta from "../../components/common/PageMeta";
import AntenatalTimeline from "../../components/antenatal/AntenatalTimeline";
import {
  antenatalPricingLabel,
  fetchAntenatalCare,
  fetchAntenatalWomen,
  fetchMaternityStaffing,
  openAntenatalCare,
  invoiceStatusLabel,
  recordAntenatalArrival,
  type AntenatalCare,
  type AntenatalPricing,
  type AntenatalWoman,
} from "../../api/antenatal";
import { appLocale, tr, tx, txn } from "../../i18n";

const field = "h-11 w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-900 outline-none transition focus:border-rose-400 focus:ring-4 focus:ring-rose-500/10 dark:border-slate-700 dark:bg-slate-950 dark:text-white";
const card = "rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm sm:p-6 dark:border-slate-800 dark:bg-slate-900";

/** What the reception tells the woman about payment after opening or arrival. */
const billingNote = (care: AntenatalCare) => {
  const waiting = care.visits.find((visit) => visit.id === care.waitingVisitId);
  const bill = waiting?.billing ?? (waiting?.number === 1 ? care.packageBilling : null);
  if (bill) return ` Facture CPN de ${new Intl.NumberFormat(appLocale()).format(bill.amount)} CDF : ${invoiceStatusLabel(bill.status)}.`;
  if (care.pricing?.mode === "PER_PREGNANCY") return " Visite incluse dans le forfait de la grossesse.";
  return " CPN gratuite : aucune facture.";
};

const initials = (name?: string | null) => (name || "?").split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("");

/**
 * Reception: opens the antenatal follow-up (CPN recentrée) of a woman and
 * records her arrivals. Each visit goes to the maternity nurses on duty;
 * men are never proposed.
 */
export default function CpnReception() {
  const [search, setSearch] = useState("");
  const [women, setWomen] = useState<AntenatalWoman[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<AntenatalWoman | null>(null);
  const [care, setCare] = useState<AntenatalCare | null>(null);
  const [staffing, setStaffing] = useState<{ onDuty: number; available: boolean; pricing?: AntenatalPricing } | null>(null);
  const [mode, setMode] = useState<"lmp" | "weeks">("lmp");
  const [form, setForm] = useState({ lastMenstrualPeriod: "", gestationalWeeks: "", gravida: "", parity: "" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadStaffing = useCallback(() => fetchMaternityStaffing().then(setStaffing).catch(() => setStaffing(null)), []);

  useEffect(() => { void loadStaffing(); const timer = window.setInterval(loadStaffing, 60_000); return () => window.clearInterval(timer); }, [loadStaffing]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    const timer = window.setTimeout(() => {
      fetchAntenatalWomen(search)
        .then((rows) => { if (alive) setWomen(rows); })
        .catch(() => { if (alive) setWomen([]); })
        .finally(() => { if (alive) setLoading(false); });
    }, search ? 300 : 0);
    return () => { alive = false; window.clearTimeout(timer); };
  }, [search]);

  const choose = (woman: AntenatalWoman) => {
    setSelected(woman);
    setCare(null);
    setError(null);
    setNotice(null);
    setForm({ lastMenstrualPeriod: "", gestationalWeeks: "", gravida: "", parity: "" });
    if (woman.care) fetchAntenatalCare(woman.care.id).then(setCare).catch((caught) => setError(caught instanceof Error ? caught.message : "Dossier indisponible."));
  };

  const run = async (action: () => Promise<AntenatalCare>, message: string) => {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const next = await action();
      setCare(next);
      setNotice(`${message}${billingNote(next)}`);
      setWomen((current) => current.map((woman) => woman.id === next.patient.id ? { ...woman, care: { id: next.id, weeks: next.weeks, expectedDeliveryDate: next.expectedDeliveryDate, visitsDone: next.visits.filter((visit) => visit.status === "DONE").length, waiting: true } } : woman));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Action impossible.");
    } finally {
      setSaving(false);
      void loadStaffing();
    }
  };

  const open = () => selected && run(() => openAntenatalCare({
    patientId: selected.id,
    ...(mode === "lmp" ? { lastMenstrualPeriod: form.lastMenstrualPeriod } : { gestationalWeeks: Number(form.gestationalWeeks) }),
    ...(form.gravida ? { gravida: Number(form.gravida) } : {}),
    ...(form.parity ? { parity: Number(form.parity) } : {}),
  }), "Suivi ouvert : la patiente est attendue par les infirmiers de la maternité pour sa CPN 1.");

  const arrival = () => care && run(() => recordAntenatalArrival(care.id), "Arrivée enregistrée : la patiente est orientée vers la maternité.");

  const maternityClosed = staffing !== null && !staffing.available;
  const canOpen = !saving && !maternityClosed && (mode === "lmp" ? Boolean(form.lastMenstrualPeriod) : Number(form.gestationalWeeks) >= 2);
  const nextVisit = care?.visits.find((visit) => visit.status === "PLANNED" || visit.status === "MISSED");

  return (
    <div className="space-y-6">
      <PageMeta title={tx("Consultations prénatales | Aulia Care")} description={tx("Ouverture du suivi CPN et arrivées des femmes enceintes")} />

      <section className="relative isolate overflow-hidden rounded-[2rem] bg-gradient-to-br from-[#0a1d3a] via-[#5b1530] to-[#e11d48] p-6 text-white shadow-xl sm:p-8">
        <div aria-hidden="true" className="pointer-events-none absolute -right-16 -top-24 -z-10 h-72 w-72 rounded-full bg-white/10 blur-3xl" />
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-4">
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/25"><HeartHandshake size={28} strokeWidth={1.75} /></span>
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-white/70">{tx("Réception · Maternité")}</p>
              <h1 className="mt-1 text-2xl font-semibold sm:text-3xl">{tx("Consultations prénatales")}</h1>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-white/80">{tx("CPN recentrée : quatre contacts (avant 16 semaines, 24–28, vers 32 et à 36 semaines). Chaque arrivée est envoyée aux infirmiers de la maternité en poste.")}</p>
              <p className="mt-3 inline-flex rounded-full bg-white/15 px-3 py-1 text-xs font-semibold ring-1 ring-white/25">{tx("Tarif :")} {txn(antenatalPricingLabel(staffing?.pricing))}</p>
            </div>
          </div>
          <div className={`shrink-0 rounded-2xl px-4 py-3 ring-1 ${maternityClosed ? "bg-white text-rose-700 ring-white" : "bg-white/10 ring-white/20"}`}>
            <p className={`text-xs ${maternityClosed ? "text-rose-600" : "text-white/70"}`}>{tx("Infirmiers de la maternité en poste")}</p>
            <p className="mt-0.5 text-2xl font-semibold tabular-nums">{staffing ? txn(staffing.onDuty) : "…"}</p>
          </div>
        </div>
      </section>

      {maternityClosed && (
        <p className="flex items-start gap-2 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-100">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" /> {tx("Aucun infirmier de la maternité n’est en poste : les CPN ne peuvent pas être orientées pour le moment.")}
        </p>
      )}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        <section className={card}>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white">{tx("Patientes")}</h2>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">{tx("Seules les femmes sont proposées. Sans recherche : les grossesses suivies.")}</p>
          <label className="relative mt-4 block">
            <Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={tx("Nom ou téléphone…")} className={`${field} pl-10`} />
          </label>
          <ul className="mt-4 space-y-2">
            {loading && <li className="flex items-center gap-2 px-2 py-3 text-sm text-slate-500"><Loader2 size={14} className="animate-spin" /> {tx("Recherche…")}</li>}
            {!loading && women.length === 0 && <li className="rounded-2xl border border-dashed border-slate-200 px-4 py-8 text-center text-sm text-slate-500 dark:border-slate-700">{search ? tx("Aucune patiente trouvée. Enregistrez-la d’abord à l’admission.") : tx("Aucune grossesse suivie pour le moment. Recherchez une patiente.")}</li>}
            {!loading && women.map((woman) => (
              <li key={woman.id}>
                <button type="button" onClick={() => choose(woman)} className={`flex w-full items-center gap-3 rounded-2xl border p-3 text-left transition ${selected?.id === woman.id ? "border-rose-300 bg-rose-50/70 dark:border-rose-500/40 dark:bg-rose-500/10" : "border-slate-200 hover:border-slate-300 dark:border-slate-800"}`}>
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-rose-100 text-sm font-semibold text-rose-700 dark:bg-rose-500/15 dark:text-rose-200">{txn(initials(woman.name))}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold text-slate-900 dark:text-white">{txn(woman.name)}</span>
                    <span className="block text-xs text-slate-500">{txn([woman.age !== null ? `${woman.age} ans` : null, woman.phone].filter(Boolean).join(" · ")) || "—"}</span>
                  </span>
                  {woman.care ? (
                    <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ${woman.care.waiting ? "bg-amber-100 text-amber-800" : "bg-rose-100 text-rose-800"}`}>{woman.care.waiting ? tx("En attente") : tr("{0} SA", woman.care.weeks)}</span>
                  ) : <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300">{tx("Pas de suivi")}</span>}
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section className={card}>
          {!selected ? (
            <div className="flex h-full min-h-72 flex-col items-center justify-center text-center">
              <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 dark:bg-rose-500/10"><UserRound size={26} /></span>
              <p className="mt-4 font-semibold text-slate-800 dark:text-slate-100">{tx("Choisissez une patiente")}</p>
              <p className="mt-1 max-w-xs text-sm text-slate-500">{tx("Ouvrez son suivi de grossesse ou enregistrez son arrivée pour la prochaine CPN.")}</p>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="flex items-center gap-3">
                <span className="flex h-12 w-12 items-center justify-center rounded-full bg-rose-100 font-semibold text-rose-700 dark:bg-rose-500/15 dark:text-rose-200">{txn(initials(selected.name))}</span>
                <div>
                  <h2 className="text-lg font-semibold text-slate-900 dark:text-white">{txn(selected.name)}</h2>
                  <p className="text-sm text-slate-500">{selected.age !== null ? tr("{0} ans", selected.age) : tx("Âge non renseigné")}</p>
                </div>
              </div>

              {notice && <p className="flex items-start gap-2 rounded-2xl bg-emerald-50 px-4 py-3 text-sm text-emerald-900 dark:bg-emerald-500/10 dark:text-emerald-100"><CheckCircle2 size={16} className="mt-0.5 shrink-0" />{txn(notice)}</p>}
              {error && <p className="rounded-2xl bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:bg-rose-500/10 dark:text-rose-200">{txn(error)}</p>}

              {care ? (
                <>
                  <AntenatalTimeline care={care} />
                  <div className="flex flex-col gap-3 border-t border-slate-100 pt-5 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
                    <p className="text-sm text-slate-500">
                      {care.waitingVisitId ? tx("La patiente est déjà attendue à la maternité.") : nextVisit ? tr("Prochaine visite : CPN {0}.", nextVisit.number) : tx("Les quatre contacts sont faits : une visite supplémentaire sera ouverte.")}
                    </p>
                    <button type="button" onClick={arrival} disabled={saving || Boolean(care.waitingVisitId) || maternityClosed || care.status !== "ACTIVE"}
                      className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-rose-600 px-5 text-sm font-semibold text-white shadow-sm hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50">
                      {saving ? <Loader2 size={16} className="animate-spin" /> : <Baby size={16} />} {tx("Enregistrer l’arrivée")}
                    </button>
                  </div>
                </>
              ) : selected.care ? (
                <p className="flex items-center gap-2 text-sm text-slate-500"><Loader2 size={14} className="animate-spin" /> {tx("Chargement du dossier…")}</p>
              ) : (
                <div className="space-y-4">
                  <div>
                    <p className="text-sm font-medium text-slate-700 dark:text-slate-200">{tx("Ouvrir le suivi de grossesse")}</p>
                    <div className="mt-2 inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1 dark:border-slate-700 dark:bg-slate-900">
                      {([["lmp", "Date des dernières règles"], ["weeks", "Âge de la grossesse"]] as const).map(([key, label]) => (
                        <button key={key} type="button" onClick={() => setMode(key)} className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${mode === key ? "bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white" : "text-slate-500"}`}>{txn(label)}</button>
                      ))}
                    </div>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-3">
                    {mode === "lmp" ? (
                      <label className="block sm:col-span-1"><span className="mb-1 block text-xs font-medium text-slate-600">{tx("Dernières règles *")}</span><input type="date" value={form.lastMenstrualPeriod} max={new Date().toISOString().slice(0, 10)} onChange={(event) => setForm((current) => ({ ...current, lastMenstrualPeriod: event.target.value }))} className={field} /></label>
                    ) : (
                      <label className="block"><span className="mb-1 block text-xs font-medium text-slate-600">{tx("Semaines (SA) *")}</span><input type="number" min={2} max={43} value={form.gestationalWeeks} onChange={(event) => setForm((current) => ({ ...current, gestationalWeeks: event.target.value }))} className={field} /></label>
                    )}
                    <label className="block"><span className="mb-1 block text-xs font-medium text-slate-600">{tx("Gestité")}</span><input type="number" min={1} max={25} value={form.gravida} onChange={(event) => setForm((current) => ({ ...current, gravida: event.target.value }))} placeholder={tx("Grossesses")} className={field} /></label>
                    <label className="block"><span className="mb-1 block text-xs font-medium text-slate-600">{tx("Parité")}</span><input type="number" min={0} max={25} value={form.parity} onChange={(event) => setForm((current) => ({ ...current, parity: event.target.value }))} placeholder={tx("Accouchements")} className={field} /></label>
                  </div>
                  <button type="button" onClick={open} disabled={!canOpen}
                    className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-rose-600 px-5 text-sm font-semibold text-white shadow-sm hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto">
                    {saving ? <Loader2 size={16} className="animate-spin" /> : <HeartHandshake size={16} />} {tx("Ouvrir le suivi et envoyer à la maternité")}
                  </button>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
