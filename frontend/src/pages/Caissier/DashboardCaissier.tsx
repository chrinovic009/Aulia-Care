import React, { useEffect, useMemo, useState } from "react";
import DashboardWelcome from "../../components/common/DashboardWelcome";
import { Link } from "react-router-dom";
import { cashApi, money } from "../../api/cash";
import {
  applyInvoiceDiscount,
  authorizePatientDischarge,
  createPayment,
  fetchAllInvoices,
  fetchAllPayments,
  fetchPatientBillingSummary,
  fetchPatientsAwaitingPayment,
  PatientBillingSummary,
  CashierPatient,
} from "../../api/cashier";
import { appLocale, tr, tx, txn } from "../../i18n";

const fmt = (value: number | string | { toString: () => string }) => {
  const num = typeof value === "number" ? value : Number(value?.toString?.() ?? value);
  return Number.isFinite(num) ? num.toLocaleString(appLocale(), { maximumFractionDigits: 0 }) : "0";
};

interface PaymentRecord {
  id: string;
  patientId: string;
  patientName: string;
  invoiceId: string;
  amount: number;
  method: string;
  paidAt: string;
  reference?: string;
  createdAt: string;
}

const DashboardCaissier: React.FC = () => {
  const [patients, setPatients] = useState<CashierPatient[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [invoices, setInvoices] = useState<Array<{ id: string; balanceDue?: number | string; status?: string; totalAmount?: number | string }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [processing, setProcessing] = useState<string | null>(null);
  const [paying, setPaying] = useState<{ patient: CashierPatient; invoice: CashierPatient['invoices'][number] } | null>(null);
  const [cash, setCash] = useState<{ open: boolean; rate: number | null } | null>(null);
  useEffect(() => { cashApi.mySession().then((mine) => setCash({ open: Boolean(mine.session), rate: mine.rate?.usdToCdf ?? null })).catch(() => setCash(null)); }, [paying]);
  const [filter, setFilter] = useState<"EN_ATTENTE_DE_PAIEMENT" | "EN_ATTENTE_VALIDATION_CAISSE" | "ALL">("ALL");
  const [authorizationPatient, setAuthorizationPatient] = useState<CashierPatient | null>(null);
  const [billingSummary, setBillingSummary] = useState<PatientBillingSummary | null>(null);
  const [discountInvoiceId, setDiscountInvoiceId] = useState("");
  const [discountAmount, setDiscountAmount] = useState("");
  const [discountReason, setDiscountReason] = useState("");
  const welcome = <DashboardWelcome eyebrow={tx("Aulia Care · Caisse")} description={tx("Retrouvez les paiements en attente et les autorisations de sortie à vérifier.")} actionLabel={tx("Ouvrir la facturation")} to="/caissier/facturation" />;

  const load = async () => {
    try {
      setLoading(true);
      setError(null);
      const [patientsData, paymentsData, invoicesData] = await Promise.all([
        fetchPatientsAwaitingPayment(),
        fetchAllPayments(),
        fetchAllInvoices(),
      ]);
      setPatients(patientsData);
      setPayments(paymentsData);
      setInvoices(invoicesData);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur lors du chargement des donnees");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    const interval = window.setInterval(load, 30000);
    return () => window.clearInterval(interval);
  }, []);

  const filteredPatients = useMemo(() => {
    const list = filter === "ALL" ? patients : patients.filter((patient) =>
      filter === "EN_ATTENTE_DE_PAIEMENT"
        ? patient.invoices.length > 0
        : patient.workflowStatus === filter,
    );
    return [...list].sort(
      (a, b) => new Date(b.arrivalAt || b.createdAt).getTime() - new Date(a.arrivalAt || a.createdAt).getTime(),
    );
  }, [patients, filter]);

  const totals = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    const paymentsToday = payments.filter((payment) => payment.paidAt.slice(0, 10) === today);
    const totalCollected = payments.reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
    const totalCollectedToday = paymentsToday.reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
    const totalOutstanding = invoices.reduce((sum, invoice) => sum + Number(invoice.balanceDue || 0), 0);
    const pendingCount = patients.filter((patient) => patient.invoices.length > 0).length;
    const validationCount = patients.filter((patient) => patient.workflowStatus === "EN_ATTENTE_VALIDATION_CAISSE").length;

    return {
      totalCollected,
      totalCollectedToday,
      totalOutstanding,
      paymentsTodayCount: paymentsToday.length,
      pendingCount,
      validationCount,
      totalCount: patients.length,
    };
  }, [payments, invoices, patients]);

  const handleProcessPayment = (patient: CashierPatient, invoice: CashierPatient['invoices'][number]) => setPaying({ patient, invoice });
  const confirmPayment = async (choice: PaymentChoice) => {
    if (!paying) return;
    const { patient, invoice } = paying;
    try {
      setProcessing(invoice.id);
      await createPayment({
        invoiceId: invoice.id,
        amount: choice.currency === "CDF" ? choice.amount : Number(invoice.balanceDue),
        method: choice.method,
        currency: choice.currency,
        paidAmount: choice.currency === "USD" ? choice.amount : undefined,
        reference: `AU-${patient.firstName.charAt(0)}${patient.lastName.charAt(0)}-${Date.now()}`,
      });
      setPaying(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur lors du traitement du paiement");
    } finally {
      setProcessing(null);
    }
  };

  const openAuthorization = async (patient: CashierPatient) => {
    try {
      setProcessing(patient.id);
      setAuthorizationPatient(patient);
      const summary = await fetchPatientBillingSummary(patient.id);
      setBillingSummary(summary);
      setDiscountInvoiceId(summary.invoices.find((invoice) => Number(invoice.balanceDue) > 0)?.id || summary.invoices[0]?.id || "");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur lors du chargement de l'autorisation");
    } finally {
      setProcessing(null);
    }
  };

  const refreshAuthorization = async () => {
    if (!authorizationPatient) return;
    const summary = await fetchPatientBillingSummary(authorizationPatient.id);
    setBillingSummary(summary);
    setDiscountInvoiceId(summary.invoices.find((invoice) => Number(invoice.balanceDue) > 0)?.id || summary.invoices[0]?.id || "");
  };

  const handleApplyDiscount = async () => {
    if (!discountInvoiceId || !discountAmount) return;
    try {
      setProcessing(discountInvoiceId);
      await applyInvoiceDiscount(discountInvoiceId, Number(discountAmount), discountReason);
      setDiscountAmount("");
      setDiscountReason("");
      await refreshAuthorization();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur lors de la reduction");
    } finally {
      setProcessing(null);
    }
  };

  const handleAuthorizeDischarge = async () => {
    if (!authorizationPatient) return;
    try {
      setProcessing(authorizationPatient.id);
      await authorizePatientDischarge(authorizationPatient.id);
      setAuthorizationPatient(null);
      setBillingSummary(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur lors de l'autorisation de sortie");
    } finally {
      setProcessing(null);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen space-y-5 p-4 sm:p-6">
        {txn(welcome)}
        <div className="flex h-48 items-center justify-center text-lg text-gray-600">{tx("Chargement des donnees...")}</div>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6">
      <div className="mb-5">{txn(welcome)}</div>
      {error && <div className="mb-4 rounded border border-red-200 bg-red-50 p-3 text-sm text-red-700">{txn(error)}</div>}
      {cash && !cash.open && <div className="mb-4 rounded border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{tx("Votre caisse n’est pas ouverte : ouvrez-la dans")} <Link to="/caissier/caisse" className="font-semibold underline">{tx("Ma caisse")}</Link> {tx("avant d’encaisser des espèces.")}</div>}
      {paying && <PaymentDialog balance={Number(paying.invoice.balanceDue)} rate={cash?.rate ?? null} cashOpen={Boolean(cash?.open)} busy={processing === paying.invoice.id} onCancel={() => setPaying(null)} onConfirm={(choice) => void confirmPayment(choice)} />}

      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-5">
        <Metric label={tx("Total encaisse")} value={`${fmt(totals.totalCollected)} CDF`} />
        <Metric label={tx("Aujourd'hui")} value={`${fmt(totals.totalCollectedToday)} CDF`} hint={tr("{0} paiement(s)", totals.paymentsTodayCount)} />
        <Metric label={tx("En attente paiement")} value={String(totals.pendingCount)} tone="orange" />
        <Metric label={tx("Autorisations sortie")} value={String(totals.validationCount)} tone="blue" />
        <Metric label={tx("Reste a recouvrer")} value={`${fmt(totals.totalOutstanding)} CDF`} tone="red" />
      </div>

      <div className="mb-4 flex flex-wrap gap-2">
        <FilterButton active={filter === "ALL"} onClick={() => setFilter("ALL")}>{tx("Tous (")}{txn(totals.totalCount)})</FilterButton>
        <FilterButton active={filter === "EN_ATTENTE_DE_PAIEMENT"} onClick={() => setFilter("EN_ATTENTE_DE_PAIEMENT")}>{tx("Paiements (")}{txn(totals.pendingCount)})</FilterButton>
        <FilterButton active={filter === "EN_ATTENTE_VALIDATION_CAISSE"} onClick={() => setFilter("EN_ATTENTE_VALIDATION_CAISSE")}>{tx("Autorisations (")}{txn(totals.validationCount)})</FilterButton>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1.4fr_0.8fr]">
        <section>
          <h2 className="mb-3 text-lg font-medium">{tx("Dossiers caisse")}</h2>
          <div className="max-h-[680px] space-y-2 overflow-y-auto">
            {filteredPatients.length === 0 ? (
              <div className="rounded bg-white p-4 text-center text-sm text-gray-600">{tx("Aucun dossier en attente.")}</div>
            ) : (
              filteredPatients.map((patient) => (
                <article key={patient.id} className="rounded border-2 border-slate-200 bg-white p-4">
                  <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                    <div>
                      <div className="text-lg font-bold">{txn(patient.firstName)} {txn(patient.lastName)}</div>
                      <div className="mt-1 text-sm text-gray-600">{tx("Service:")} {txn(patient.service)} {tx("- Tel:")} {txn(patient.phone) || "-"}</div>
                      <div className="mt-2 text-sm">
                        {patient.invoices.length ? (
                          <span className="font-semibold">{patient.invoices.length} {tx("facture(s) à régler")}</span>
                        ) : (
                          <span className="text-gray-500">{tx("Aucune facture à régler")}</span>
                        )}
                      </div>
                      <div className="mt-2 text-xs text-gray-500">{tx("Arrivee:")} {txn(new Date(patient.arrivalAt || patient.createdAt).toLocaleString(appLocale()))}</div>
                    </div>
                    <div className="flex flex-col gap-2">
                      {patient.invoices.length > 0 && (
                        <div className="space-y-2">
                          {patient.invoices.map((invoice) => (
                            <div key={invoice.id} className="rounded border p-2 text-sm">
                              <div>{txn(invoice.type)} {tx("— reste")} {txn(fmt(invoice.balanceDue))} {tx("CDF")}</div>
                              <button
                                onClick={() => handleProcessPayment(patient, invoice)}
                                disabled={processing === invoice.id}
                                className="mt-2 rounded bg-green-600 px-4 py-2 font-semibold text-white hover:bg-green-700 disabled:opacity-50"
                              >
                                {processing === invoice.id ? tx("Traitement...") : tx("Régler cette facture")}
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                      {patient.workflowStatus === "EN_ATTENTE_VALIDATION_CAISSE" ? (
                        <button
                          onClick={() => openAuthorization(patient)}
                          disabled={processing === patient.id}
                          className="rounded bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                        >
                          {processing === patient.id ? tx("Chargement...") : tx("Autorisation sortie")}
                        </button>
                      ) : null}
                    </div>
                  </div>
                </article>
              ))
            )}
          </div>
        </section>

        <section>
          <h2 className="mb-3 font-medium">{tx("Paiements recents")}</h2>
          <div className="max-h-[500px] overflow-y-auto rounded bg-white p-2 shadow">
            {payments.slice(0, 20).map((payment) => (
              <div key={payment.id} className="flex justify-between border-b py-2 last:border-b-0">
                <div>
                  <div className="text-sm font-medium">{txn(payment.patientName)}</div>
                  <div className="text-xs text-gray-500">{txn(payment.method)} - {txn(payment.reference) || "-"}</div>
                </div>
                <div className="text-right">
                  <div className="text-sm font-medium">{txn(fmt(payment.amount))} {tx("CDF")}</div>
                  <div className="text-xs text-gray-500">{txn(new Date(payment.createdAt).toLocaleTimeString(appLocale()))}</div>
                </div>
              </div>
            ))}
            {payments.length === 0 && <div className="p-3 text-sm text-gray-600">{tx("Aucun paiement recent.")}</div>}
          </div>
        </section>
      </div>

      {authorizationPatient && billingSummary && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded bg-white p-6 shadow-xl">
            <div className="mb-4 flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase text-slate-500">{tx("Autorisation de sortie")}</p>
                <h2 className="text-xl font-bold">{txn(billingSummary.patient.name)}</h2>
                <p className="text-sm text-slate-600">{txn(billingSummary.patient.phone) || tx("Telephone non renseigne")}</p>
              </div>
              <button onClick={() => setAuthorizationPatient(null)} className="rounded border px-3 py-2 text-sm">{tx("Fermer")}</button>
            </div>

            <div className="mb-4 grid gap-3 sm:grid-cols-3">
              <Metric label={tx("Total factures")} value={`${fmt(billingSummary.totalAmount)} CDF`} />
              <Metric label={tx("Total paye")} value={`${fmt(billingSummary.totalPaid)} CDF`} tone="green" />
              <Metric label={tx("Reste a payer")} value={`${fmt(billingSummary.balanceDue)} CDF`} tone="red" />
            </div>

            <div className="overflow-x-auto overscroll-x-contain rounded border">
              <table className="w-full text-sm">
                <thead className="bg-slate-50">
                  <tr>
                    <th className="p-3 text-left">{tx("Facture")}</th>
                    <th className="p-3 text-right">{tx("Montant")}</th>
                    <th className="p-3 text-right">{tx("Paye")}</th>
                    <th className="p-3 text-right">{tx("Reste")}</th>
                    <th className="p-3 text-left">{tx("Statut")}</th>
                  </tr>
                </thead>
                <tbody>
                  {billingSummary.invoices.map((invoice) => (
                    <tr key={invoice.id} className="border-t">
                      <td className="p-3">{txn(invoice.type)}</td>
                      <td className="p-3 text-right">{txn(fmt(invoice.totalAmount))} {tx("CDF")}</td>
                      <td className="p-3 text-right text-green-700">{txn(fmt(invoice.paidAmount))} {tx("CDF")}</td>
                      <td className="p-3 text-right text-red-700">{txn(fmt(invoice.balanceDue))} {tx("CDF")}</td>
                      <td className="p-3">{txn(invoice.status)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mt-4 rounded border bg-slate-50 p-4">
              <h3 className="mb-3 font-semibold">{tx("Reduction apres discussion avec le patient")}</h3>
              <div className="grid gap-3 md:grid-cols-[1fr_160px_1.5fr_auto]">
                <select value={discountInvoiceId} onChange={(e) => setDiscountInvoiceId(e.target.value)} className="rounded border px-3 py-2 text-sm">
                  {billingSummary.invoices.map((invoice) => (
                    <option key={invoice.id} value={invoice.id}>{txn(invoice.type)} {tx("- reste")} {txn(fmt(invoice.balanceDue))} {tx("CDF")}</option>
                  ))}
                </select>
                <input value={discountAmount} onChange={(e) => setDiscountAmount(e.target.value)} placeholder={tx("Montant")} className="rounded border px-3 py-2 text-sm" />
                <input value={discountReason} onChange={(e) => setDiscountReason(e.target.value)} placeholder={tx("Motif")} className="rounded border px-3 py-2 text-sm" />
                <button onClick={handleApplyDiscount} className="rounded bg-slate-900 px-4 py-2 text-sm font-semibold text-white">{tx("Appliquer")}</button>
              </div>
            </div>

            <div className="mt-4 flex justify-end">
              <button
                onClick={handleAuthorizeDischarge}
                disabled={billingSummary.balanceDue > 0 || processing === authorizationPatient.id}
                className="rounded bg-green-700 px-5 py-3 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
              >
                {billingSummary.balanceDue > 0 ? tx("Solde non regle") : tx("Autoriser la sortie")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

function Metric({ label, value, hint, tone = "default" }: { label: string; value: string; hint?: string; tone?: "default" | "green" | "orange" | "blue" | "red" }) {
  const colors = {
    default: "text-slate-900",
    green: "text-green-700",
    orange: "text-orange-700",
    blue: "text-blue-700",
    red: "text-red-700",
  };
  return (
    <div className="rounded bg-white p-3 text-center shadow">
      <div className="text-sm text-gray-500">{txn(label)}</div>
      <div className={`text-xl font-bold ${colors[tone]}`}>{txn(value)}</div>
      {hint && <div className="text-xs text-gray-600">{txn(hint)}</div>}
    </div>
  );
}

function FilterButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} className={`rounded px-4 py-2 text-sm ${active ? "bg-slate-900 text-white" : "border bg-white"}`}>
      {children}
    </button>
  );
}

type PaymentChoice = { method: string; currency: "CDF" | "USD"; amount: number };

/** Payment at the desk: method, currency (USD converted at the rate of the day by the server), partial amount allowed. */
function PaymentDialog({ balance, rate, cashOpen, busy, onCancel, onConfirm }: { balance: number; rate: number | null; cashOpen: boolean; busy: boolean; onCancel: () => void; onConfirm: (choice: PaymentChoice) => void }) {
  const [method, setMethod] = useState("CASH");
  const [currency, setCurrency] = useState<"CDF" | "USD">("CDF");
  const [amount, setAmount] = useState(String(balance));
  const value = Number(amount.replace(",", "."));
  const inCdf = currency === "USD" ? (rate ? value * rate : NaN) : value;
  const problem = !Number.isFinite(value) || value <= 0 ? "Montant invalide." : currency === "USD" && !rate ? "Taux du jour non fixé par la finance." : inCdf > balance + 0.01 ? "Le montant dépasse le solde dû." : method === "CASH" && !cashOpen ? "Ouvrez votre caisse pour encaisser des espèces." : null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="w-full max-w-md space-y-3 rounded-xl bg-white p-5 shadow-xl dark:bg-slate-900">
        <h3 className="text-lg font-semibold">{tx("Encaisser · solde")} {txn(money(balance))}</h3>
        <div className="grid grid-cols-2 gap-2">
          <select className="rounded border px-2 py-2 text-sm dark:bg-slate-950" value={method} onChange={(e) => setMethod(e.target.value)}><option value="CASH">{tx("Espèces")}</option><option value="MOBILE_MONEY">{tx("Mobile money")}</option><option value="M_PESA">{tx("M-Pesa")}</option><option value="AIRTEL_MONEY">{tx("Airtel Money")}</option><option value="BANK_TRANSFER">{tx("Virement")}</option></select>
          <select className="rounded border px-2 py-2 text-sm dark:bg-slate-950" value={currency} onChange={(e) => { const next = e.target.value as "CDF" | "USD"; setCurrency(next); setAmount(next === "USD" && rate ? String(Math.ceil((balance / rate) * 100) / 100) : String(balance)); }}><option value="CDF">{tx("Francs (FC)")}</option><option value="USD">{tx("Dollars ($)")}</option></select>
        </div>
        <input className="w-full rounded border px-3 py-2 text-sm dark:bg-slate-950" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        {currency === "USD" && rate && <p className="text-xs text-slate-500">{tx("Taux du jour : 1 $ =")} {txn(money(rate))} {tx("· soit")} {txn(money(Math.min(inCdf, balance)))} {tx("imputés")}</p>}
        {problem && <p className="text-xs text-rose-700">{txn(problem)}</p>}
        <div className="flex justify-end gap-2"><button className="rounded border px-3 py-2 text-sm" onClick={onCancel}>{tx("Annuler")}</button><button className="rounded bg-slate-900 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50" disabled={Boolean(problem) || busy} onClick={() => onConfirm({ method, currency, amount: currency === "USD" ? value : Math.min(value, balance) })}>{tx("Encaisser")}</button></div>
      </div>
    </div>
  );
}

export default DashboardCaissier;
