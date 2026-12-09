import { useCallback, useEffect, useState } from "react";
import { Download, RefreshCw, Send, ShieldCheck } from "lucide-react";
import PageMeta from "../../components/common/PageMeta";
import { AdminPageShell, Panel, StatCard } from "../Administration/adminUi";
import { apiFetch } from "../../config/api";
import { btn, day, downloadCsv, errorText, fc, ghost, input, post } from "../Logistique/ui";
import { tr, tx, txn } from "../../i18n";

type Claim = { id: string; status: string; amountClaimed: string; amountApproved: string | null; rejectionReason: string | null; createdAt: string; submittedAt: string | null; patient: { firstName: string; lastName: string }; policy: { policyNumber: string; insurance: { id: string; name: string } }; invoice: { id: string; issuedAt: string } | null };
type Insurer = { insuranceId: string; name: string; claimed: number; approved: number; pending: number; count: number };
const STATUS: Record<string, string> = { DRAFT: "À transmettre", SUBMITTED: "Transmise", IN_REVIEW: "En examen", APPROVED: "Acceptée", REJECTED: "Rejetée", PAID: "Réglée" };

/** Tiers payant : assurances et mutuelles — demandes, bordereaux mensuels, décisions, règlements. */
export default function TiersPayant() {
  const [claims, setClaims] = useState<Claim[]>([]);
  const [insurers, setInsurers] = useState<Insurer[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const load = useCallback(async () => { try { const data = await apiFetch<{ claims: Claim[]; byInsurer: Insurer[] }>("/insurance-claims"); setClaims(data.claims); setInsurers(data.byInsurer); setError(null); } catch (caught) { setError(errorText(caught, "Chargement impossible.")); } }, []);
  useEffect(() => { void load(); }, [load]);
  const act = async (work: () => Promise<unknown>, done: string) => { try { await work(); if (done) setMessage(done); setError(null); setSelected([]); await load(); } catch (caught) { setError(errorText(caught, "Action impossible.")); } };
  const decide = (claim: Claim) => {
    const amount = window.prompt(tr("Montant accepté par {0} (réclamé : {1}) :", claim.policy.insurance.name, fc(claim.amountClaimed)), String(Number(claim.amountClaimed)));
    if (amount === null) return;
    const reason = Number(amount) < Number(claim.amountClaimed) ? window.prompt(tx("Motif du rejet (total ou partiel) :")) ?? "" : "";
    void act(() => post(`/insurance-claims/${claim.id}/decision`, { amountApproved: Number(amount), rejectionReason: reason }), "Décision enregistrée ; la part refusée revient au compte du patient.");
  };

  return (
    <AdminPageShell title={tx("Tiers payant (assurances et mutuelles)")} subtitle={tx("Les montants encaissés « par assurance » deviennent des demandes de remboursement, regroupées par assureur dans un bordereau mensuel ; décisions et règlements préparent les écritures comptables.")}
      actions={<><button className={btn} onClick={() => void act(async () => { const r = await post<{ created: number; withoutPolicy: string[] }>("/insurance-claims/generate"); setMessage(`${r.created} demande(s) créée(s)${r.withoutPolicy.length ? ` ; ${r.withoutPolicy.length} facture(s) sans police active à régulariser` : ""}.`); }, "")}><ShieldCheck size={16} /> {tx("Préparer les demandes (31 j)")}</button><button className={ghost} onClick={() => void load()}><RefreshCw size={16} /></button></>}>
      <PageMeta title={tx("Tiers payant")} description={tx("Assurances et mutuelles")} />
      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{txn(error)}</p>}
      {message && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">{txn(message)}</p>}
      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard icon={<ShieldCheck size={18} />} label={tx("Réclamé")} value={fc(insurers.reduce((s, i) => s + i.claimed, 0))} />
        <StatCard icon={<ShieldCheck size={18} />} tone="amber" label={tx("En attente de décision")} value={fc(insurers.reduce((s, i) => s + i.pending, 0))} />
        <StatCard icon={<ShieldCheck size={18} />} tone="green" label={tx("Accepté")} value={fc(insurers.reduce((s, i) => s + i.approved, 0))} />
      </div>
      <Panel title={tx("Par assureur")}>
        <div className="mb-2 flex items-center gap-2 text-sm">{tx("Bordereau du mois")} <input className={`${input} w-40`} type="month" value={month} onChange={(e) => setMonth(e.target.value)} /></div>
        <table className="w-full text-sm"><thead><tr className="text-left text-slate-500"><th>{tx("Assureur")}</th><th>{tx("Demandes")}</th><th>{tx("Réclamé")}</th><th>{tx("En attente")}</th><th>{tx("Accepté")}</th><th /></tr></thead>
          <tbody>{insurers.map((row) => <tr key={row.insuranceId} className="border-t border-slate-100 dark:border-slate-800"><td className="py-1 font-medium">{txn(row.name)}</td><td>{txn(row.count)}</td><td>{txn(fc(row.claimed))}</td><td>{txn(fc(row.pending))}</td><td>{txn(fc(row.approved))}</td>
            <td><button className={ghost} onClick={() => void apiFetch<{ filename: string; csv: string }>(`/insurance-claims/bordereau/${row.insuranceId}?month=${month}`).then((r) => downloadCsv(r.filename, r.csv)).catch((e) => setError(errorText(e, "Bordereau indisponible.")))}><Download size={14} /> {tx("Bordereau")}</button></td></tr>)}</tbody></table>
      </Panel>
      <Panel title={tx("Demandes")}>
        {selected.length > 0 && <button className={`${btn} mb-2`} onClick={() => void act(() => post("/insurance-claims/submit", { ids: selected }), `${selected.length} demande(s) transmise(s).`)}><Send size={16} /> {tx("Transmettre la sélection")}</button>}
        <table className="w-full text-sm"><thead><tr className="text-left text-slate-500"><th /><th>{tx("Assureur")}</th><th>{tx("Adhérent")}</th><th>{tx("Patient")}</th><th>{tx("Facture")}</th><th>{tx("Réclamé")}</th><th>{tx("Statut")}</th><th>{tx("Accepté")}</th><th /></tr></thead>
          <tbody>{claims.map((claim) => (
            <tr key={claim.id} className="border-t border-slate-100 dark:border-slate-800">
              <td>{claim.status === "DRAFT" && <input type="checkbox" checked={selected.includes(claim.id)} onChange={(e) => setSelected(e.target.checked ? [...selected, claim.id] : selected.filter((id) => id !== claim.id))} />}</td>
              <td className="py-1">{txn(claim.policy.insurance.name)}</td><td>{txn(claim.policy.policyNumber)}</td><td>{txn(claim.patient.lastName)} {txn(claim.patient.firstName)}</td><td>{txn(day(claim.invoice?.issuedAt))}</td><td>{txn(fc(claim.amountClaimed))}</td>
              <td>{txn(STATUS[claim.status]) ?? txn(claim.status)}{claim.rejectionReason ? <span className="block text-xs text-red-600">{txn(claim.rejectionReason)}</span> : null}</td><td>{claim.amountApproved === null ? "—" : txn(fc(claim.amountApproved))}</td>
              <td>{["SUBMITTED", "IN_REVIEW"].includes(claim.status) && <button className={ghost} onClick={() => decide(claim)}>{tx("Décision")}</button>}{claim.status === "APPROVED" && <button className={ghost} onClick={() => { const reference = window.prompt(tx("Référence du virement :")) ?? ""; void act(() => post(`/insurance-claims/${claim.id}/paid`, { method: "BANK_TRANSFER", reference }), "Règlement enregistré."); }}>{tx("Réglée")}</button>}</td>
            </tr>
          ))}</tbody></table>
      </Panel>
    </AdminPageShell>
  );
}
