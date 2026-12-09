import { useCallback, useEffect, useState } from "react";
import { Droplet, PenLine, Pill, RefreshCw } from "lucide-react";
import PageMeta from "../../components/common/PageMeta";
import { AdminPageShell, Panel, StatCard } from "../Administration/adminUi";
import { apiFetch } from "../../config/api";
import { useAuth } from "../../context/AuthContext";
import { PatientSearch } from "../Unites/shared";
import { appLocale, tr, tx, txn } from "../../i18n";

type Colleague = { id: string; firstName: string; lastName: string };
type Drug = { id: string; name: string; form: string | null; unit: string; balance: number; alertBelow: number | null; low: boolean; active: boolean };
type Movement = { id: string; movement: string; quantity: number; balanceBefore: number; balanceAfter: number; occurredAt: string; patient?: { firstName: string; lastName: string } | null; prescriber: string | null; reason: string | null; lot: string | null; performedBy?: string | null; witness?: string | null; witnessId: string | null; witnessedAt: string | null; drug?: { name: string; form: string | null; unit: string } };
type Transfusion = { id: string; patient: { firstName: string; lastName: string }; product: string; bagNumber: string; bagGroup: string; patientGroup: string; status: string; startedAt: string; endedAt: string | null; checkedById: string; checkConfirmedAt: string | null; reaction: string | null; volumeMl: number | null };
type TransfusionData = { transfusions: Transfusion[]; bedsideChecks: string[]; reactions: string[]; products: string[]; groups: string[] };

const input = "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950";
const btn = "inline-flex items-center gap-2 rounded-lg bg-aulia-teal px-3 py-2 text-sm font-semibold text-white disabled:opacity-50";
const ghost = "inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200";
const when = (iso?: string | null) => (iso ? new Date(iso).toLocaleString(appLocale(), { dateStyle: "short", timeStyle: "short" }) : "—");
const post = <T,>(path: string, body: unknown = {}) => apiFetch<T>(path, { method: "POST", body: JSON.stringify(body) });
const MOVES: Record<string, string> = { RECEPTION: "Réception", DISPENSE: "Dispensation", RETURN: "Retour", DESTRUCTION: "Destruction", INVENTORY: "Inventaire" };
const CHECKS: Record<string, string> = { IDENTITE_PATIENT: "Identité du patient vérifiée", CONCORDANCE_PRESCRIPTION: "Concordance avec la prescription", CONCORDANCE_POCHE: "Concordance poche / fiche de délivrance", CONTROLE_ULTIME_GROUPE: "Contrôle ultime au lit (groupe)", INTEGRITE_PEREMPTION: "Intégrité et péremption de la poche", CONSTANTES_AVANT: "Constantes prises avant la pose" };
const PRODUCT_LABEL: Record<string, string> = { CGR: "Globules rouges (CGR)", SANG_TOTAL: "Sang total", PFC: "Plasma frais congelé", PLAQUETTES: "Plaquettes" };

/**
 * Registre des stupéfiants (solde courant, double signature) et traçabilité
 * transfusionnelle (poche, groupes, contrôles au lit à deux, réaction).
 */
export default function Registres() {
  const { currentUser } = useAuth();
  const role = currentUser?.primaryRole ?? "";
  const [tab, setTab] = useState<"drugs" | "transfusions">(role === "PHARMACIST" || role === "ANESTHESIOLOGIST" ? "drugs" : "transfusions");
  const [drugs, setDrugs] = useState<{ drugs: Drug[]; toCountersign: Movement[] } | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [register, setRegister] = useState<Movement[]>([]);
  const [transfusions, setTransfusions] = useState<TransfusionData | null>(null);
  const [colleagues, setColleagues] = useState<Colleague[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [newDrug, setNewDrug] = useState({ name: "", form: "", unit: "ampoule", alertBelow: "" });
  const [move, setMove] = useState({ movement: "DISPENSE", quantity: "", prescriber: "", service: "", lot: "", expiry: "", supplier: "", reason: "", witnessId: "" });
  const [movePatient, setMovePatient] = useState<{ id: string; label: string } | null>(null);
  const [tfPatient, setTfPatient] = useState<{ id: string; label: string } | null>(null);
  const [tf, setTf] = useState({ product: "CGR", bagNumber: "", bagGroup: "O+", patientGroup: "O+", bagExpiry: "", crossmatchDone: false, prescriber: "", checkedById: "", checks: [] as string[] });
  const [ending, setEnding] = useState<Transfusion | null>(null);
  const [endForm, setEndForm] = useState({ volumeMl: "", reaction: "AUCUNE", reactionDetails: "" });

  const load = useCallback(async () => {
    try {
      const [d, t, c] = await Promise.allSettled([apiFetch<{ drugs: Drug[]; toCountersign: Movement[] }>("/registers/controlled-drugs"), apiFetch<TransfusionData>("/registers/transfusions"), apiFetch<Colleague[]>("/registers/colleagues")]);
      if (d.status === "fulfilled") setDrugs(d.value);
      if (t.status === "fulfilled") setTransfusions(t.value);
      if (c.status === "fulfilled") setColleagues(c.value);
      setError(null);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Chargement impossible."); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (selected) void apiFetch<{ movements: Movement[] }>(`/registers/controlled-drugs/${selected}`).then((r) => setRegister(r.movements)).catch(() => setRegister([])); }, [selected, drugs]);
  const act = async (work: () => Promise<unknown>, done: string) => {
    try { await work(); setMessage(done); setError(null); await load(); return true; } catch (caught) { setError(caught instanceof Error ? caught.message : "Action impossible."); return false; }
  };
  const drug = drugs?.drugs.find((row) => row.id === selected) ?? null;
  const pick = (setter: (value: { id: string; label: string }) => void) => (patient: { id: string; firstName: string; lastName: string }) => setter({ id: patient.id, label: `${patient.lastName} ${patient.firstName}` });
  const colleagueSelect = (value: string, onChange: (id: string) => void, label: string) => (
    <select className={input} value={value} onChange={(event) => onChange(event.target.value)}>
      <option value="">{txn(label)}</option>
      {colleagues.map((person) => <option key={person.id} value={person.id}>{txn(person.lastName)} {txn(person.firstName)}</option>)}
    </select>
  );
  const inProgress = transfusions?.transfusions.filter((row) => row.status === "IN_PROGRESS") ?? [];
  const toConfirm = transfusions?.transfusions.filter((row) => row.checkedById === currentUser?.id && !row.checkConfirmedAt) ?? [];

  return (
    <AdminPageShell title={tx("Registres réglementaires")} subtitle={tx("Registre des stupéfiants (solde courant, double signature) et traçabilité transfusionnelle (poche, groupes, contrôles au lit à deux, hémovigilance).")}>
      <PageMeta title={tx("Registres — stupéfiants et transfusions")} description={tx("Registre des stupéfiants et traçabilité transfusionnelle")} />
      <div className="mb-4 flex flex-wrap gap-2">
        <button className={tab === "drugs" ? btn : ghost} onClick={() => setTab("drugs")}><Pill size={16} /> {tx("Stupéfiants")}</button>
        <button className={tab === "transfusions" ? btn : ghost} onClick={() => setTab("transfusions")}><Droplet size={16} /> {tx("Transfusions")}</button>
        <button className={ghost} onClick={() => void load()}><RefreshCw size={16} /> {tx("Actualiser")}</button>
      </div>
      {error && <p className="mb-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{txn(error)}</p>}
      {message && <p className="mb-3 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">{txn(message)}</p>}

      {tab === "drugs" && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <StatCard icon={<Pill size={18} />} label={tx("Produits au registre")} value={String(drugs?.drugs.length ?? 0)} />
            <StatCard icon={<Pill size={18} />} tone="red" label={tx("Sous le seuil d’alerte")} value={String(drugs?.drugs.filter((row) => row.low).length ?? 0)} />
            <StatCard icon={<PenLine size={18} />} label={tx("À contre-signer par moi")} value={String(drugs?.toCountersign.length ?? 0)} />
          </div>
          {!!drugs?.toCountersign.length && (
            <Panel title={tx("Mouvements à contre-signer (vous êtes témoin)")}>
              {drugs.toCountersign.map((row) => (
                <div key={row.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 py-2 text-sm last:border-0">
                  <span>{txn(when(row.occurredAt))} · {txn(MOVES[row.movement])} · {txn(row.drug?.name)} {txn(row.drug?.form) ?? ""} · {txn(row.quantity)} {txn(row.drug?.unit)} {tx("· solde")} {txn(row.balanceBefore)} → {txn(row.balanceAfter)}</span>
                  <button className={btn} onClick={() => void act(() => post(`/registers/controlled-drug-movements/${row.id}/countersign`), "Mouvement contre-signé.")}><PenLine size={14} /> {tx("Contre-signer")}</button>
                </div>
              ))}
            </Panel>
          )}
          <Panel title={tx("Produits")}>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {drugs?.drugs.map((row) => (
                <button key={row.id} onClick={() => setSelected(row.id)} className={`rounded-lg border p-3 text-left text-sm ${selected === row.id ? "border-aulia-teal" : "border-slate-200 dark:border-slate-700"}`}>
                  <div className="font-semibold">{txn(row.name)} {txn(row.form) ?? ""}</div>
                  <div className={row.low ? "text-rose-600" : "text-slate-500"}>{tx("Solde :")} {txn(row.balance)} {txn(row.unit)}{row.low ? tx(" — seuil atteint") : ""}</div>
                </button>
              ))}
            </div>
            {["PHARMACIST", "MEDICAL_DIRECTOR", "ADMIN", "SUPER_ADMIN"].includes(role) && (
              <div className="mt-3 grid gap-2 sm:grid-cols-5">
                <input className={input} placeholder={tx("Produit (ex. Morphine)")} value={newDrug.name} onChange={(e) => setNewDrug({ ...newDrug, name: e.target.value })} />
                <input className={input} placeholder={tx("Forme / dosage")} value={newDrug.form} onChange={(e) => setNewDrug({ ...newDrug, form: e.target.value })} />
                <input className={input} placeholder={tx("Unité")} value={newDrug.unit} onChange={(e) => setNewDrug({ ...newDrug, unit: e.target.value })} />
                <input className={input} type="number" placeholder={tx("Seuil d’alerte")} value={newDrug.alertBelow} onChange={(e) => setNewDrug({ ...newDrug, alertBelow: e.target.value })} />
                <button className={btn} disabled={!newDrug.name} onClick={() => void act(() => post("/registers/controlled-drugs", { ...newDrug, alertBelow: newDrug.alertBelow ? Number(newDrug.alertBelow) : undefined }), "Produit ajouté au registre.").then((ok) => ok && setNewDrug({ name: "", form: "", unit: "ampoule", alertBelow: "" }))}>{tx("Ajouter")}</button>
              </div>
            )}
          </Panel>
          {drug && (
            <Panel title={tr("Registre — {0} {1} (solde {2} {3})", drug.name, drug.form ?? "", drug.balance, drug.unit)}>
              <div className="grid gap-2 sm:grid-cols-3">
                <select className={input} value={move.movement} onChange={(e) => setMove({ ...move, movement: e.target.value })}>{Object.entries(MOVES).map(([key, label]) => <option key={key} value={key}>{txn(label)}</option>)}</select>
                <input className={input} type="number" placeholder={move.movement === "INVENTORY" ? tx("Quantité comptée") : tx("Quantité")} value={move.quantity} onChange={(e) => setMove({ ...move, quantity: e.target.value })} />
                {["DISPENSE", "DESTRUCTION", "INVENTORY"].includes(move.movement) && txn(colleagueSelect(move.witnessId, (id) => setMove({ ...move, witnessId: id }), "Témoin (contre-signe)"))}
                {move.movement === "DISPENSE" && <>
                  <div className="sm:col-span-2">{movePatient ? <div className="flex items-center gap-2 text-sm">{tx("Patient :")} <b>{txn(movePatient.label)}</b><button className={ghost} onClick={() => setMovePatient(null)}>{tx("Changer")}</button></div> : <PatientSearch onPick={pick(setMovePatient)} />}</div>
                  <input className={input} placeholder={tx("Prescripteur")} value={move.prescriber} onChange={(e) => setMove({ ...move, prescriber: e.target.value })} />
                  <input className={input} placeholder={tx("Service")} value={move.service} onChange={(e) => setMove({ ...move, service: e.target.value })} />
                </>}
                {move.movement === "RECEPTION" && <>
                  <input className={input} placeholder={tx("Lot")} value={move.lot} onChange={(e) => setMove({ ...move, lot: e.target.value })} />
                  <input className={input} type="date" value={move.expiry} onChange={(e) => setMove({ ...move, expiry: e.target.value })} />
                  <input className={input} placeholder={tx("Fournisseur")} value={move.supplier} onChange={(e) => setMove({ ...move, supplier: e.target.value })} />
                </>}
                {move.movement !== "RECEPTION" && move.movement !== "DISPENSE" && <input className={`${input} sm:col-span-2`} placeholder={tx("Motif")} value={move.reason} onChange={(e) => setMove({ ...move, reason: e.target.value })} />}
                <button className={btn} disabled={!move.quantity} onClick={() => void act(() => post(`/registers/controlled-drugs/${drug.id}/movements`, { ...move, quantity: Number(move.quantity), patientId: movePatient?.id, expiry: move.expiry || undefined, witnessId: move.witnessId || undefined }), "Mouvement inscrit au registre.").then((ok) => { if (ok) { setMove({ ...move, quantity: "", reason: "", lot: "", expiry: "" }); setMovePatient(null); } })}>{tx("Inscrire")}</button>
              </div>
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr className="text-left text-slate-500"><th>{tx("Date")}</th><th>{tx("Mouvement")}</th><th>{tx("Qté")}</th><th>{tx("Solde")}</th><th>{tx("Patient / motif")}</th><th>{tx("Par")}</th><th>{tx("Témoin")}</th></tr></thead>
                  <tbody>{register.map((row) => (
                    <tr key={row.id} className="border-t border-slate-100 dark:border-slate-800">
                      <td>{txn(when(row.occurredAt))}</td><td>{txn(MOVES[row.movement])}</td><td>{txn(row.quantity)}</td><td>{txn(row.balanceBefore)} → {txn(row.balanceAfter)}</td>
                      <td>{row.patient ? `${row.patient.lastName} ${row.patient.firstName} (${row.prescriber ?? ""})` : txn(row.reason) ?? txn(row.lot) ?? "—"}</td>
                      <td>{txn(row.performedBy)}</td><td>{row.witness ? `${row.witness}${row.witnessedAt ? " ✓" : " (en attente)"}` : "—"}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            </Panel>
          )}
        </div>
      )}

      {tab === "transfusions" && transfusions && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <StatCard icon={<Droplet size={18} />} label={tx("En cours")} value={String(inProgress.length)} />
            <StatCard icon={<Droplet size={18} />} tone="red" label={tx("Réactions (90 j)")} value={String(transfusions.transfusions.filter((row) => row.status === "REACTION").length)} />
            <StatCard icon={<PenLine size={18} />} label={tx("Contrôles à confirmer par moi")} value={String(toConfirm.length)} />
          </div>
          {!!toConfirm.length && (
            <Panel title={tx("Vous êtes second contrôleur")}>
              {toConfirm.map((row) => (
                <div key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                  <span>{txn(row.patient.lastName)} {txn(row.patient.firstName)} {tx("· poche")} {txn(row.bagNumber)} ({txn(row.bagGroup)} → {txn(row.patientGroup)})</span>
                  <button className={btn} onClick={() => void act(() => post(`/registers/transfusions/${row.id}/confirm`), "Contrôle confirmé.")}>{tx("Je confirme le contrôle")}</button>
                </div>
              ))}
            </Panel>
          )}
          <Panel title={tx("Nouvelle transfusion")}>
            <div className="grid gap-2 sm:grid-cols-3">
              <div className="sm:col-span-3">{tfPatient ? <div className="flex items-center gap-2 text-sm">{tx("Patient :")} <b>{txn(tfPatient.label)}</b><button className={ghost} onClick={() => setTfPatient(null)}>{tx("Changer")}</button></div> : <PatientSearch onPick={pick(setTfPatient)} />}</div>
              <select className={input} value={tf.product} onChange={(e) => setTf({ ...tf, product: e.target.value })}>{transfusions.products.map((p) => <option key={p} value={p}>{txn(PRODUCT_LABEL[p]) ?? txn(p)}</option>)}</select>
              <input className={input} placeholder={tx("N° de poche")} value={tf.bagNumber} onChange={(e) => setTf({ ...tf, bagNumber: e.target.value })} />
              <input className={input} type="date" title={tx("Péremption de la poche")} value={tf.bagExpiry} onChange={(e) => setTf({ ...tf, bagExpiry: e.target.value })} />
              <label className="text-xs text-slate-500">{tx("Groupe de la poche")}<select className={input} value={tf.bagGroup} onChange={(e) => setTf({ ...tf, bagGroup: e.target.value })}>{transfusions.groups.map((g) => <option key={g}>{txn(g)}</option>)}</select></label>
              <label className="text-xs text-slate-500">{tx("Groupe du patient")}<select className={input} value={tf.patientGroup} onChange={(e) => setTf({ ...tf, patientGroup: e.target.value })}>{transfusions.groups.map((g) => <option key={g}>{txn(g)}</option>)}</select></label>
              <input className={input} placeholder={tx("Prescripteur")} value={tf.prescriber} onChange={(e) => setTf({ ...tf, prescriber: e.target.value })} />
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={tf.crossmatchDone} onChange={(e) => setTf({ ...tf, crossmatchDone: e.target.checked })} /> {tx("Épreuve de compatibilité faite")}</label>
              {txn(colleagueSelect(tf.checkedById, (id) => setTf({ ...tf, checkedById: id }), "Second contrôleur"))}
            </div>
            <div className="mt-3 grid gap-1 sm:grid-cols-2">
              {transfusions.bedsideChecks.map((check) => (
                <label key={check} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={tf.checks.includes(check)} onChange={(e) => setTf({ ...tf, checks: e.target.checked ? [...tf.checks, check] : tf.checks.filter((c) => c !== check) })} /> {txn(CHECKS[check]) ?? txn(check)}</label>
              ))}
            </div>
            <button className={`${btn} mt-3`} disabled={!tfPatient || !tf.bagNumber} onClick={() => void act(() => post("/registers/transfusions", { ...tf, patientId: tfPatient?.id, bedsideChecks: tf.checks }), "Transfusion débutée et tracée.").then((ok) => { if (ok) { setTf({ ...tf, bagNumber: "", bagExpiry: "", checks: [], crossmatchDone: false }); setTfPatient(null); } })}>{tx("Débuter la transfusion")}</button>
          </Panel>
          <Panel title={tx("Transfusions (90 jours)")}>
            <table className="w-full text-sm">
              <thead><tr className="text-left text-slate-500"><th>{tx("Début")}</th><th>{tx("Patient")}</th><th>{tx("Produit")}</th><th>{tx("Poche")}</th><th>{tx("Groupes")}</th><th>{tx("Statut")}</th><th /></tr></thead>
              <tbody>{transfusions.transfusions.map((row) => (
                <tr key={row.id} className="border-t border-slate-100 dark:border-slate-800">
                  <td>{txn(when(row.startedAt))}</td><td>{txn(row.patient.lastName)} {txn(row.patient.firstName)}</td><td>{txn(PRODUCT_LABEL[row.product]) ?? txn(row.product)}</td><td>{txn(row.bagNumber)}</td><td>{txn(row.bagGroup)} → {txn(row.patientGroup)}</td>
                  <td>{row.status === "IN_PROGRESS" ? tx("En cours") : row.status === "REACTION" ? tr("Réaction : {0}", row.reaction) : tr("Terminée{0}", row.volumeMl ? ` (${row.volumeMl} ml)` : "")}{row.checkConfirmedAt ? "" : tx(" · contrôle non confirmé")}</td>
                  <td>{row.status === "IN_PROGRESS" && <button className={ghost} onClick={() => { setEnding(row); setEndForm({ volumeMl: "", reaction: "AUCUNE", reactionDetails: "" }); }}>{tx("Terminer")}</button>}</td>
                </tr>
              ))}</tbody>
            </table>
            {ending && (
              <div className="mt-3 grid gap-2 rounded-lg border border-slate-200 p-3 sm:grid-cols-4 dark:border-slate-700">
                <input className={input} type="number" placeholder={tx("Volume passé (ml)")} value={endForm.volumeMl} onChange={(e) => setEndForm({ ...endForm, volumeMl: e.target.value })} />
                <select className={input} value={endForm.reaction} onChange={(e) => setEndForm({ ...endForm, reaction: e.target.value })}>{transfusions.reactions.map((r) => <option key={r} value={r}>{txn(r.replace(/_/g, " ").toLowerCase())}</option>)}</select>
                <input className={input} placeholder={tx("Détails de la réaction")} value={endForm.reactionDetails} onChange={(e) => setEndForm({ ...endForm, reactionDetails: e.target.value })} />
                <button className={btn} onClick={() => void act(() => post(`/registers/transfusions/${ending.id}/end`, { ...endForm, volumeMl: endForm.volumeMl ? Number(endForm.volumeMl) : undefined }), "Transfusion clôturée.").then((ok) => ok && setEnding(null))}>{tx("Clôturer")}</button>
              </div>
            )}
          </Panel>
        </div>
      )}
    </AdminPageShell>
  );
}
