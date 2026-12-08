import { useCallback, useEffect, useState } from "react";
import { Banknote, Coins, HandCoins, Landmark, RefreshCw, Wallet } from "lucide-react";
import PageMeta from "../../components/common/PageMeta";
import PageBreadcrumb from "../../components/common/PageBreadCrumb";
import { AdminPageShell, Panel, StatCard } from "../Administration/adminUi";
import { cashApi, money, type CashSession, type Deposit, type Rate, type Receivables } from "../../api/cash";
import { PatientSearch } from "../Unites/shared";
import { useAuth } from "../../context/AuthContext";
import type { PatientSummary } from "../../api/careWorkflow";

const input = "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950";
const btn = "inline-flex items-center gap-2 rounded-lg bg-aulia-teal px-4 py-2 text-sm font-semibold text-white disabled:opacity-50";
const ghost = "inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200";
const n = (value: string | number | null | undefined) => Number(value ?? 0);

/**
 * Cash desk: rate of the day, the cashier's session (opening float, cash
 * expected, counted closing, variance explained), deposits (caution) and
 * receivables. Finance sets the rate and receives the closed sessions.
 */
export default function MaCaisse() {
  const { currentUser } = useAuth();
  const isFinance = ["FINANCE", "ADMIN", "SUPER_ADMIN"].includes(currentUser?.primaryRole ?? "");
  const isCashier = ["CASHIER", "FINANCE", "ADMIN"].includes(currentUser?.primaryRole ?? "");
  const [rate, setRate] = useState<Rate>(null);
  const [session, setSession] = useState<CashSession | null>(null);
  const [sessions, setSessions] = useState<CashSession[]>([]);
  const [deposits, setDeposits] = useState<Deposit[]>([]);
  const [receivables, setReceivables] = useState<Receivables | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({ openingCdf: "", openingUsd: "", countedCdf: "", countedUsd: "", note: "", rate: "" });
  const [depositFor, setDepositFor] = useState<PatientSummary | null>(null);
  const [deposit, setDeposit] = useState({ currency: "CDF" as "CDF" | "USD", paidAmount: "", method: "CASH", note: "" });

  const load = useCallback(async () => {
    try {
      if (isCashier) { const mine = await cashApi.mySession(); setSession(mine.session); setRate(mine.rate); } else setRate(await cashApi.rate());
      setDeposits(await cashApi.deposits());
      setReceivables(await cashApi.receivables());
      if (isFinance) setSessions(await cashApi.sessions(30));
      setError(null);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Chargement impossible."); }
  }, [isCashier, isFinance]);
  useEffect(() => { void load(); }, [load]);
  const act = async (work: () => Promise<unknown>, done: string) => {
    try { await work(); setMessage(done); setError(null); await load(); } catch (caught) { setError(caught instanceof Error ? caught.message : "Action impossible."); }
  };

  return (
    <AdminPageShell title="Caisse" subtitle="Ouverture avec fonds de caisse, encaissements en francs congolais et en dollars au taux du jour, clôture comptée, cautions et créances."
      actions={<button onClick={() => void load()} className={ghost}><RefreshCw size={15} /> Actualiser</button>}>
      <PageMeta title="Caisse | Aulia Care" description="Sessions de caisse, devises, cautions et créances" />
      <PageBreadcrumb pageTitle="Caisse" />
      {error && <p className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      {message && <p className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{message}</p>}

      <div className="grid gap-4 md:grid-cols-4">
        <StatCard icon={<Coins size={18} />} label="Taux du jour (1 $)" value={rate ? money(rate.usdToCdf) : "non fixé"} tone={rate?.isToday ? "green" : "amber"} hint={rate && !rate.isToday ? `dernier taux : ${rate.day.slice(0, 10)}` : undefined} />
        <StatCard icon={<Wallet size={18} />} label="Ma caisse" value={session ? "ouverte" : "fermée"} tone={session ? "green" : "slate"} hint={session ? `depuis ${new Date(session.openedAt).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}` : undefined} />
        <StatCard icon={<HandCoins size={18} />} label="Cautions détenues" value={money(deposits.reduce((sum, item) => sum + item.remainingCdf, 0))} tone="blue" />
        <StatCard icon={<Landmark size={18} />} label="Créances" value={receivables ? money(receivables.total) : "—"} tone="red" hint={receivables ? `${money(receivables.buckets["90+"])} de plus de 90 jours` : undefined} />
      </div>

      {isFinance && (
        <Panel title="Taux USD → CDF du jour" subtitle="Fixé chaque matin par la finance ; un paiement en dollars est refusé tant qu’aucun taux n’existe.">
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-sm">1 $ = <input className={`${input} w-40`} inputMode="decimal" value={form.rate} onChange={(e) => setForm({ ...form, rate: e.target.value })} placeholder={rate ? String(rate.usdToCdf) : "2850"} /></label>
            <button className={btn} disabled={!Number(form.rate)} onClick={() => void act(() => cashApi.setRate(Number(form.rate)), "Taux du jour enregistré.")}>Enregistrer le taux</button>
          </div>
        </Panel>
      )}

      {isCashier && (
        <Panel title="Ma session de caisse" subtitle="Tous vos encaissements en espèces s’ajoutent à la caisse ouverte ; à la clôture, comptez l’argent : l’écart est calculé et doit être expliqué.">
          {!session ? (
            <div className="flex flex-wrap items-end gap-2">
              <label className="text-sm">Fonds de caisse (FC)<input className={input} inputMode="decimal" value={form.openingCdf} onChange={(e) => setForm({ ...form, openingCdf: e.target.value })} /></label>
              <label className="text-sm">Fonds de caisse ($)<input className={input} inputMode="decimal" value={form.openingUsd} onChange={(e) => setForm({ ...form, openingUsd: e.target.value })} /></label>
              <button className={btn} onClick={() => void act(() => cashApi.open(n(form.openingCdf), n(form.openingUsd)), "Caisse ouverte.")}><Banknote size={15} /> Ouvrir ma caisse</button>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid gap-2 text-sm sm:grid-cols-3">
                <p className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">Fonds d’ouverture : <strong>{money(session.opening.CDF)}</strong> · <strong>{money(session.opening.USD, "USD")}</strong></p>
                <p className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">Attendu en caisse : <strong>{money(session.expected.CDF)}</strong> · <strong>{money(session.expected.USD, "USD")}</strong></p>
                <p className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">Encaissements : <strong>{session.paymentsCount}</strong></p>
              </div>
              <div className="grid gap-2 sm:grid-cols-4">
                <label className="text-sm">Compté (FC)<input className={input} inputMode="decimal" value={form.countedCdf} onChange={(e) => setForm({ ...form, countedCdf: e.target.value })} /></label>
                <label className="text-sm">Compté ($)<input className={input} inputMode="decimal" value={form.countedUsd} onChange={(e) => setForm({ ...form, countedUsd: e.target.value })} /></label>
                <label className="text-sm sm:col-span-2">Explication d’un écart<input className={input} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} /></label>
              </div>
              {form.countedCdf !== "" && <p className="text-sm">Écart : <strong className={n(form.countedCdf) - session.expected.CDF === 0 ? "text-emerald-700" : "text-rose-700"}>{money(n(form.countedCdf) - session.expected.CDF)}</strong> · <strong className={n(form.countedUsd) - session.expected.USD === 0 ? "text-emerald-700" : "text-rose-700"}>{money(n(form.countedUsd) - session.expected.USD, "USD")}</strong></p>}
              <button className={btn} disabled={form.countedCdf === ""} onClick={() => void act(() => cashApi.close(session.id, n(form.countedCdf), n(form.countedUsd), form.note), "Caisse clôturée : remettez l’argent à la finance.")}>Clôturer ma caisse</button>
            </div>
          )}
        </Panel>
      )}

      {isCashier && (
        <Panel title="Cautions" subtitle="Encaissées à l’admission en hospitalisation, imputées sur les factures du séjour (depuis la facturation), le reste remboursé.">
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="space-y-2">
              {!depositFor ? <PatientSearch onPick={setDepositFor} /> : (
                <div className="space-y-2">
                  <p className="text-sm font-semibold">{depositFor.firstName} {depositFor.lastName} <button className="ml-2 text-xs text-aulia-teal" onClick={() => setDepositFor(null)}>changer</button></p>
                  <div className="grid gap-2 sm:grid-cols-3">
                    <select className={input} value={deposit.currency} onChange={(e) => setDeposit({ ...deposit, currency: e.target.value as "CDF" | "USD" })}><option value="CDF">Francs (FC)</option><option value="USD">Dollars ($)</option></select>
                    <input className={input} inputMode="decimal" placeholder="Montant reçu" value={deposit.paidAmount} onChange={(e) => setDeposit({ ...deposit, paidAmount: e.target.value })} />
                    <select className={input} value={deposit.method} onChange={(e) => setDeposit({ ...deposit, method: e.target.value })}><option value="CASH">Espèces</option><option value="MOBILE_MONEY">Mobile money</option><option value="M_PESA">M-Pesa</option><option value="AIRTEL_MONEY">Airtel Money</option><option value="BANK_TRANSFER">Virement</option></select>
                  </div>
                  {deposit.currency === "USD" && rate && n(deposit.paidAmount) > 0 && <p className="text-xs text-slate-500">≈ {money(n(deposit.paidAmount) * rate.usdToCdf)} au taux du jour</p>}
                  <button className={btn} disabled={!n(deposit.paidAmount)} onClick={() => void act(() => cashApi.receiveDeposit({ patientId: depositFor.id, currency: deposit.currency, paidAmount: n(deposit.paidAmount), method: deposit.method, note: deposit.note }), "Caution encaissée.").then(() => { setDepositFor(null); setDeposit({ currency: "CDF", paidAmount: "", method: "CASH", note: "" }); })}>Encaisser la caution</button>
                </div>
              )}
            </div>
            <ul className="max-h-72 space-y-1 overflow-y-auto text-sm">{deposits.length ? deposits.map((item) => (
              <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 p-2 dark:border-slate-800">
                <span><strong>{item.patient ? `${item.patient.firstName} ${item.patient.lastName}` : "Patient"}</strong> · reste {money(item.remainingCdf)} {item.currency === "USD" ? `(versé ${money(n(item.paidAmount), "USD")})` : ""}</span>
                <button className={ghost} onClick={() => { if (window.confirm("Rembourser le reste de cette caution ?")) void act(() => cashApi.refundDeposit(item.id), "Reste de la caution remboursé."); }}>Rembourser le reste</button>
              </li>
            )) : <li className="text-slate-500">Aucune caution détenue.</li>}</ul>
          </div>
        </Panel>
      )}

      {receivables && (
        <Panel title="Créances (factures non soldées)" subtitle="Par ancienneté et par patient : à relancer, sans jamais les effacer.">
          <div className="mb-3 grid gap-2 text-sm sm:grid-cols-4">{(["0-30", "31-60", "61-90", "90+"] as const).map((bucket) => <p key={bucket} className="rounded-lg border border-slate-200 p-2 dark:border-slate-700">{bucket} jours : <strong>{money(receivables.buckets[bucket])}</strong></p>)}</div>
          <div className="max-h-80 overflow-y-auto"><table className="w-full text-left text-sm"><thead className="text-xs uppercase text-slate-500"><tr><th className="py-2">Patient</th><th>Téléphone</th><th>Factures</th><th>Plus ancienne</th><th>Dû</th></tr></thead>
            <tbody>{receivables.patients.map((row) => <tr key={row.patientId} className="border-t border-slate-100 dark:border-slate-800"><td className="py-1.5 font-semibold">{row.name}</td><td>{row.phone ?? "—"}</td><td>{row.invoices}</td><td>{new Date(row.oldest).toLocaleDateString("fr-FR")}</td><td>{money(row.total)}</td></tr>)}</tbody></table></div>
        </Panel>
      )}

      {isFinance && (
        <Panel title="Sessions de caisse (30 jours)" subtitle="Une caisse clôturée est remise à la finance, qui confirme avoir reçu l’argent.">
          <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm"><thead className="text-xs uppercase text-slate-500"><tr><th className="py-2">Caissier</th><th>Ouverte</th><th>Attendu</th><th>Compté</th><th>Écart</th><th>État</th><th></th></tr></thead>
            <tbody>{sessions.map((row) => (
              <tr key={row.id} className="border-t border-slate-100 dark:border-slate-800">
                <td className="py-1.5">{row.cashier}</td><td>{new Date(row.openedAt).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}</td>
                <td>{money(row.expected.CDF)} · {money(row.expected.USD, "USD")}</td><td>{row.counted ? `${money(row.counted.CDF)} · ${money(row.counted.USD, "USD")}` : "—"}</td>
                <td className={row.variance && (row.variance.CDF !== 0 || row.variance.USD !== 0) ? "font-semibold text-rose-700" : ""}>{row.variance ? `${money(row.variance.CDF)} · ${money(row.variance.USD, "USD")}` : "—"}{row.closingNote ? <span className="block text-xs text-slate-500">{row.closingNote}</span> : null}</td>
                <td>{row.status === "OPEN" ? "ouverte" : row.status === "CLOSED" ? "à remettre" : "remise"}</td>
                <td>{row.status === "CLOSED" && <button className={ghost} onClick={() => void act(() => cashApi.handOver(row.id), "Remise de caisse confirmée.")}>Confirmer la remise</button>}</td>
              </tr>
            ))}</tbody></table></div>
        </Panel>
      )}
    </AdminPageShell>
  );
}
