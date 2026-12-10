import { useState } from "react";
import { tr, tx } from "../../../i18n";
import { Badge, buttonClass, ClinicSelect, day, Feedback, ghostClass, inputClass, money, Panel, Stat, State, Table, useAction, useClinics, useConsole } from "./shared";

type Invoice = { id: string; number: string; label: string; clinic: { name: string }; amount: number; paid: number; remaining: number; currency: string; issuedAt: string; dueAt: string; status: string; payments: Array<{ id: string; kind: string; amount: number; method: string; reference: string | null; receivedAt: string }> };
type Finance = { byCurrency: Record<string, { issued: number; received: number; refunded: number; pending: number; overdue: number; monthRevenue: number; yearRevenue: number }>; monthlyUsd: Record<string, number>; receivables: Array<{ clinicId: string; clinicName: string; currency: string; remaining: number; overdue: number }> };
const METHODS: Record<string, string> = { BANK_TRANSFER: "Virement", MOBILE_MONEY: "Mobile money", CASH: "Espèces", CARD: "Carte", CHEQUE: "Chèque", OTHER: "Autre" };

/** Onglet 6 — obligations financières, séparées des licences (droits d'usage). */
export default function Facturation() {
  const invoices = useConsole<Invoice[]>("/platform/console/invoices");
  const finance = useConsole<Finance>("/platform/console/finance");
  const clinics = useClinics();
  const { busy, message, run } = useAction(async () => { await Promise.all([invoices.reload(), finance.reload()]); });
  const [draft, setDraft] = useState({ clinicId: "", label: "", amount: "", currency: "USD", dueInDays: "30" });
  const [payment, setPayment] = useState<{ invoiceId: string; kind: string; amount: string; method: string; reference: string } | null>(null);
  const [filter, setFilter] = useState("ALL");
  const rows = (invoices.data ?? []).filter((row) => filter === "ALL" || row.status === filter);

  return (
    <div className="space-y-6">
      <Feedback message={message} />
      {!finance.data ? <State loading={finance.loading} error={finance.error} onRetry={finance.reload} /> : Object.entries(finance.data.byCurrency).map(([currency, row]) => (
        <div key={currency} className="grid gap-4 sm:grid-cols-2 xl:grid-cols-6">
          <Stat label={tr("Revenu du mois ({0})", currency)} value={money(row.monthRevenue, currency)} />
          <Stat label="Revenu de l’année" value={money(row.yearRevenue, currency)} />
          <Stat label="Paiements reçus" value={money(row.received, currency)} tone="good" />
          <Stat label="En attente" value={money(row.pending, currency)} tone={row.pending ? "warn" : "default"} />
          <Stat label="Impayés (échus)" value={money(row.overdue, currency)} tone={row.overdue ? "bad" : "default"} />
          <Stat label="Remboursements" value={money(row.refunded, currency)} />
        </div>
      ))}
      <div className="grid gap-6 xl:grid-cols-2">
        <Panel title="Créances par établissement">
          <Table head={["Établissement", "Reste dû", "Dont échu"]} empty="Aucune créance." rows={(finance.data?.receivables ?? []).map((row) => [row.clinicName, money(row.remaining, row.currency), row.overdue ? <span key="o" className="text-red-600">{money(row.overdue, row.currency)}</span> : "—"])} />
        </Panel>
        <Panel title="Revenu mensuel (USD)">
          <Table head={["Mois", "Encaissé net"]} empty="Aucun encaissement cette année." rows={Object.entries(finance.data?.monthlyUsd ?? {}).sort().map(([month, amount]) => [month, money(amount)])} />
        </Panel>
      </div>
      <Panel title="Émettre une facture">
        <div className="grid gap-3 md:grid-cols-5">
          <ClinicSelect value={draft.clinicId} onChange={(id) => setDraft({ ...draft, clinicId: id })} clinics={clinics.data ?? []} />
          <input className={inputClass} placeholder={tx("Libellé (installation, formation…)")} value={draft.label} onChange={(event) => setDraft({ ...draft, label: event.target.value })} />
          <div className="flex gap-2"><input className={inputClass} placeholder={tx("Montant")} inputMode="decimal" value={draft.amount} onChange={(event) => setDraft({ ...draft, amount: event.target.value })} /><input className={`${inputClass} w-20`} value={draft.currency} onChange={(event) => setDraft({ ...draft, currency: event.target.value })} /></div>
          <label className="text-xs text-gray-500">{tx("Échéance (jours)")}<input className={inputClass} value={draft.dueInDays} onChange={(event) => setDraft({ ...draft, dueInDays: event.target.value })} /></label>
          <button type="button" className={buttonClass} disabled={busy || !draft.clinicId || !draft.label || !draft.amount} onClick={async () => { if (await run("/platform/console/invoices", "POST", draft, tx("Facture émise."))) setDraft({ ...draft, label: "", amount: "" }); }}>{tx("Émettre")}</button>
        </div>
      </Panel>
      {payment ? (
        <Panel title={payment.kind === "REFUND" ? "Enregistrer un remboursement" : "Enregistrer un paiement"} action={<button type="button" className={ghostClass} onClick={() => setPayment(null)}>{tx("Fermer")}</button>}>
          <div className="grid gap-3 md:grid-cols-4">
            <input className={inputClass} placeholder={tx("Montant")} inputMode="decimal" value={payment.amount} onChange={(event) => setPayment({ ...payment, amount: event.target.value })} />
            <select className={inputClass} value={payment.method} onChange={(event) => setPayment({ ...payment, method: event.target.value })}>{Object.entries(METHODS).map(([key, label]) => <option key={key} value={key}>{tx(label)}</option>)}</select>
            <input className={inputClass} placeholder={tx("Référence (bordereau, transaction)")} value={payment.reference} onChange={(event) => setPayment({ ...payment, reference: event.target.value })} />
            <button type="button" className={buttonClass} disabled={busy || !payment.amount} onClick={async () => { const { invoiceId, ...body } = payment; if (await run(`/platform/console/invoices/${invoiceId}/payments`, "POST", body, tx("Opération enregistrée."))) setPayment(null); }}>{tx("Enregistrer")}</button>
          </div>
        </Panel>
      ) : null}
      <Panel title="Factures" action={<select className={`${inputClass} w-48`} value={filter} onChange={(event) => setFilter(event.target.value)}>{["ALL", "ISSUED", "PARTIAL", "OVERDUE", "PAID", "CANCELLED"].map((status) => <option key={status} value={status}>{status === "ALL" ? tx("Toutes") : status}</option>)}</select>}>
        {!invoices.data ? <State loading={invoices.loading} error={invoices.error} onRetry={invoices.reload} /> : (
          <Table head={["N°", "Établissement", "Libellé", "Montant", "Payé / reste", "Échéance", "État", ""]} empty="Aucune facture." rows={rows.map((row) => [
            row.number, row.clinic.name, row.label, money(row.amount, row.currency),
            <span key="p">{money(row.paid, row.currency)}<br /><span className="text-xs text-gray-500">{tr("reste {0}", money(row.remaining, row.currency))}</span></span>,
            day(row.dueAt), <Badge key="s" status={row.status} />,
            row.status === "CANCELLED" ? "—" : <div key="a" className="flex flex-wrap gap-1">
              {row.remaining > 0 ? <button type="button" className={ghostClass} onClick={() => setPayment({ invoiceId: row.id, kind: "PAYMENT", amount: String(row.remaining), method: "BANK_TRANSFER", reference: "" })}>{tx("Paiement")}</button> : null}
              {row.paid > 0 ? <button type="button" className={ghostClass} onClick={() => setPayment({ invoiceId: row.id, kind: "REFUND", amount: "", method: "BANK_TRANSFER", reference: "" })}>{tx("Rembourser")}</button> : null}
              {row.paid <= 0 ? <button type="button" className={ghostClass} disabled={busy} onClick={() => { const reason = window.prompt(tx("Motif d’annulation :")); if (reason) void run(`/platform/console/invoices/${row.id}/cancel`, "POST", { reason }, tx("Facture annulée.")); }}>{tx("Annuler")}</button> : null}
            </div>,
          ])} />
        )}
      </Panel>
    </div>
  );
}
