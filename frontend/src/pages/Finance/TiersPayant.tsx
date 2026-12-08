import { useCallback, useEffect, useState } from "react";
import { Download, RefreshCw, Send, ShieldCheck } from "lucide-react";
import PageMeta from "../../components/common/PageMeta";
import { AdminPageShell, Panel, StatCard } from "../Administration/adminUi";
import { apiFetch } from "../../config/api";
import { btn, day, downloadCsv, errorText, fc, ghost, input, post } from "../Logistique/ui";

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
    const amount = window.prompt(`Montant accepté par ${claim.policy.insurance.name} (réclamé : ${fc(claim.amountClaimed)}) :`, String(Number(claim.amountClaimed)));
    if (amount === null) return;
    const reason = Number(amount) < Number(claim.amountClaimed) ? window.prompt("Motif du rejet (total ou partiel) :") ?? "" : "";
    void act(() => post(`/insurance-claims/${claim.id}/decision`, { amountApproved: Number(amount), rejectionReason: reason }), "Décision enregistrée ; la part refusée revient au compte du patient.");
  };

  return (
    <AdminPageShell title="Tiers payant (assurances et mutuelles)" subtitle="Les montants encaissés « par assurance » deviennent des demandes de remboursement, regroupées par assureur dans un bordereau mensuel ; décisions et règlements préparent les écritures comptables."
      actions={<><button className={btn} onClick={() => void act(async () => { const r = await post<{ created: number; withoutPolicy: string[] }>("/insurance-claims/generate"); setMessage(`${r.created} demande(s) créée(s)${r.withoutPolicy.length ? ` ; ${r.withoutPolicy.length} facture(s) sans police active à régulariser` : ""}.`); }, "")}><ShieldCheck size={16} /> Préparer les demandes (31 j)</button><button className={ghost} onClick={() => void load()}><RefreshCw size={16} /></button></>}>
      <PageMeta title="Tiers payant" description="Assurances et mutuelles" />
      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {message && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">{message}</p>}
      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard icon={<ShieldCheck size={18} />} label="Réclamé" value={fc(insurers.reduce((s, i) => s + i.claimed, 0))} />
        <StatCard icon={<ShieldCheck size={18} />} tone="amber" label="En attente de décision" value={fc(insurers.reduce((s, i) => s + i.pending, 0))} />
        <StatCard icon={<ShieldCheck size={18} />} tone="green" label="Accepté" value={fc(insurers.reduce((s, i) => s + i.approved, 0))} />
      </div>
      <Panel title="Par assureur">
        <div className="mb-2 flex items-center gap-2 text-sm">Bordereau du mois <input className={`${input} w-40`} type="month" value={month} onChange={(e) => setMonth(e.target.value)} /></div>
        <table className="w-full text-sm"><thead><tr className="text-left text-slate-500"><th>Assureur</th><th>Demandes</th><th>Réclamé</th><th>En attente</th><th>Accepté</th><th /></tr></thead>
          <tbody>{insurers.map((row) => <tr key={row.insuranceId} className="border-t border-slate-100 dark:border-slate-800"><td className="py-1 font-medium">{row.name}</td><td>{row.count}</td><td>{fc(row.claimed)}</td><td>{fc(row.pending)}</td><td>{fc(row.approved)}</td>
            <td><button className={ghost} onClick={() => void apiFetch<{ filename: string; csv: string }>(`/insurance-claims/bordereau/${row.insuranceId}?month=${month}`).then((r) => downloadCsv(r.filename, r.csv)).catch((e) => setError(errorText(e, "Bordereau indisponible.")))}><Download size={14} /> Bordereau</button></td></tr>)}</tbody></table>
      </Panel>
      <Panel title="Demandes">
        {selected.length > 0 && <button className={`${btn} mb-2`} onClick={() => void act(() => post("/insurance-claims/submit", { ids: selected }), `${selected.length} demande(s) transmise(s).`)}><Send size={16} /> Transmettre la sélection</button>}
        <table className="w-full text-sm"><thead><tr className="text-left text-slate-500"><th /><th>Assureur</th><th>Adhérent</th><th>Patient</th><th>Facture</th><th>Réclamé</th><th>Statut</th><th>Accepté</th><th /></tr></thead>
          <tbody>{claims.map((claim) => (
            <tr key={claim.id} className="border-t border-slate-100 dark:border-slate-800">
              <td>{claim.status === "DRAFT" && <input type="checkbox" checked={selected.includes(claim.id)} onChange={(e) => setSelected(e.target.checked ? [...selected, claim.id] : selected.filter((id) => id !== claim.id))} />}</td>
              <td className="py-1">{claim.policy.insurance.name}</td><td>{claim.policy.policyNumber}</td><td>{claim.patient.lastName} {claim.patient.firstName}</td><td>{day(claim.invoice?.issuedAt)}</td><td>{fc(claim.amountClaimed)}</td>
              <td>{STATUS[claim.status] ?? claim.status}{claim.rejectionReason ? <span className="block text-xs text-red-600">{claim.rejectionReason}</span> : null}</td><td>{claim.amountApproved === null ? "—" : fc(claim.amountApproved)}</td>
              <td>{["SUBMITTED", "IN_REVIEW"].includes(claim.status) && <button className={ghost} onClick={() => decide(claim)}>Décision</button>}{claim.status === "APPROVED" && <button className={ghost} onClick={() => { const reference = window.prompt("Référence du virement :") ?? ""; void act(() => post(`/insurance-claims/${claim.id}/paid`, { method: "BANK_TRANSFER", reference }), "Règlement enregistré."); }}>Réglée</button>}</td>
            </tr>
          ))}</tbody></table>
      </Panel>
    </AdminPageShell>
  );
}
