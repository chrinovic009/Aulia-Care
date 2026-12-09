import { useCallback, useEffect, useState } from "react";
import { Boxes, ClipboardList, PackageX, RefreshCw, ShieldAlert } from "lucide-react";
import PageMeta from "../../components/common/PageMeta";
import { AdminPageShell, Panel } from "../Administration/adminUi";
import { btn, day, errorText, fc, ghost, input, when } from "../Logistique/ui";
import { PatientSearch } from "../Unites/shared";
import { hasRole, useAuth, type RoleSlug } from "../../context/AuthContext";
import type { PatientSummary } from "../../api/careWorkflow";
import {
  assessReaction, consumeWardStock, declareReaction, fetchPfReference, fetchReactions, fetchRequisitions, fetchReturnableDispenses, fetchReturns, fetchWardStock, fetchWardUnits,
  PV_STATUS, receiveRequisition, requestRequisition, REQUISITION_STATUS, returnFromDispense, returnFromWard, searchMedications, serveRequisition, setDotation, transmitReaction,
  type Med, type MedicationReturn, type PvReference, type PvReport, type Requisition, type ReturnableDispense, type WardStockRow,
} from "../../api/hospitalFlows";
import { tr, tx, txn } from "../../i18n";

type Tab = "ward" | "requisitions" | "returns" | "pv";
const medName = (med: Med | null | undefined) => (med ? `${med.name}${med.strength ? ` ${med.strength}` : ""}` : "—");
const WARD_ROLES = ["NURSE", "MIDWIFE", "PHYSICIAN", "SURGEON", "ANESTHESIOLOGIST", "DIALYSIS_STAFF"];

function MedicationPicker({ onPick }: { onPick: (med: Med) => void }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Med[]>([]);
  useEffect(() => {
    if (query.trim().length < 2) { setResults([]); return; }
    const timer = window.setTimeout(() => { searchMedications(query).then(setResults).catch(() => setResults([])); }, 250);
    return () => window.clearTimeout(timer);
  }, [query]);
  return (
    <div className="relative">
      <input className={input} placeholder={tx("Rechercher un médicament…")} value={query} onChange={(event) => setQuery(event.target.value)} />
      {results.length > 0 && <ul className="absolute z-10 mt-1 max-h-56 w-full overflow-auto rounded-lg border border-slate-200 bg-white text-sm shadow dark:border-slate-700 dark:bg-slate-900">{results.map((med) => <li key={med.id}><button type="button" className="w-full px-3 py-1.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800" onClick={() => { onPick(med); setQuery(""); setResults([]); }}>{txn(medName(med))}</button></li>)}</ul>}
    </div>
  );
}

/**
 * Pharmacy flows beyond the counter: each unit's cabinet (agreed level,
 * stock by lot), requisitions served by FEFO from the central stock, returns
 * of unused medicines (restocked or destroyed, refunded when paid) and
 * pharmacovigilance reports with their transmission deadline.
 */
export default function FluxPharmacie() {
  const { currentUser } = useAuth();
  const role = (slug: string) => hasRole(currentUser, slug as RoleSlug);
  const pharmacist = role("PHARMACIST");
  const ward = WARD_ROLES.some(role);
  const oversight = pharmacist || role("MEDICAL_DIRECTOR") || role("ADMIN") || role("SUPER_ADMIN");
  const canDotation = pharmacist || role("MEDICAL_DIRECTOR") || role("ADMIN") || role("PHYSICIAN");
  const [tab, setTab] = useState<Tab>(ward ? "ward" : "requisitions");
  const [units, setUnits] = useState<Array<{ id: string; name: string }>>([]);
  const [unitId, setUnitId] = useState("");
  const [stock, setStock] = useState<WardStockRow[]>([]);
  const [requisitions, setRequisitions] = useState<Requisition[]>([]);
  const [returns, setReturns] = useState<MedicationReturn[]>([]);
  const [reactions, setReactions] = useState<PvReport[]>([]);
  const [reference, setReference] = useState<PvReference | null>(null);
  const [cart, setCart] = useState<Array<{ med: Med; quantity: number }>>([]);
  const [consume, setConsume] = useState({ medicationId: "", quantity: 1, patient: null as PatientSummary | null, note: "" });
  const [serving, setServing] = useState<Record<string, { served: number; refusalReason: string }>>({});
  const [dispenseQuery, setDispenseQuery] = useState("");
  const [dispenses, setDispenses] = useState<ReturnableDispense[]>([]);
  const [returnLines, setReturnLines] = useState<Record<string, { quantity: number; condition: string }>>({});
  const [refund, setRefund] = useState(true);
  const [wardReturn, setWardReturn] = useState<Record<string, { quantity: number; condition: string }>>({});
  const [pv, setPv] = useState({ patient: null as PatientSummary | null, med: null as Med | null, suspectedDrug: "", lotNumber: "", reaction: "", onsetAt: "", seriousness: [] as string[], outcome: "EN_COURS_GUERISON", actionTaken: "ARRET", dechallenge: "", rechallenge: "", otherDrugs: "" });
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [nextReqs, nextPv] = await Promise.all([fetchRequisitions(), fetchReactions()]);
      setRequisitions(nextReqs); setReactions(nextPv);
      if (oversight) setReturns(await fetchReturns());
      if (unitId) setStock(await fetchWardStock(unitId));
      setError(null);
    } catch (caught) { setError(errorText(caught, "Données indisponibles.")); }
  }, [oversight, unitId]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { fetchWardUnits().then((list) => { setUnits(list); setUnitId((current) => current || list[0]?.id || ""); }).catch(() => undefined); fetchPfReference().then(setReference).catch(() => undefined); }, []);

  const act = async (work: () => Promise<unknown>, done: string) => {
    try { await work(); setMessage(done); setError(null); await load(); return true; } catch (caught) { setError(errorText(caught, "Action impossible.")); setMessage(null); return false; }
  };
  const addToCart = (med: Med, quantity = 1) => setCart((current) => current.some((item) => item.med.id === med.id) ? current : [...current, { med, quantity }]);

  return (
    <AdminPageShell title={tx("Circuit du médicament")} subtitle={tx("Armoires de service, demandes à la pharmacie, retours de médicaments non utilisés et pharmacovigilance.")}
      actions={<button className={ghost} onClick={() => void load()}><RefreshCw size={16} /></button>}>
      <PageMeta title={tx("Circuit du médicament")} description={tx("Dotations, retours et pharmacovigilance")} />
      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{txn(error)}</p>}
      {message && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">{txn(message)}</p>}
      <div className="flex flex-wrap gap-2">
        <button className={tab === "ward" ? btn : ghost} onClick={() => setTab("ward")}><Boxes size={16} /> {tx("Armoire de service")}</button>
        <button className={tab === "requisitions" ? btn : ghost} onClick={() => setTab("requisitions")}><ClipboardList size={16} /> {tx("Demandes")}</button>
        {oversight && <button className={tab === "returns" ? btn : ghost} onClick={() => setTab("returns")}><PackageX size={16} /> {tx("Retours")}</button>}
        <button className={tab === "pv" ? btn : ghost} onClick={() => setTab("pv")}><ShieldAlert size={16} /> {tx("Pharmacovigilance")}</button>
      </div>

      {(tab === "ward" || tab === "returns") && (
        <select className={`${input} max-w-sm`} value={unitId} onChange={(event) => setUnitId(event.target.value)}>{units.map((unit) => <option key={unit.id} value={unit.id}>{txn(unit.name)}</option>)}</select>
      )}

      {tab === "ward" && (
        <>
          <Panel title={tx("Stock de l’armoire")} subtitle={tx("Dotation = quantité convenue avec la pharmacie ; « à commander » = ce qu’il manque pour y revenir.")}>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="text-left text-xs text-slate-500"><th className="p-2">{tx("Médicament")}</th><th className="p-2">{tx("Utilisable")}</th><th className="p-2">{tx("Périmé")}</th><th className="p-2">{tx("Lots")}</th><th className="p-2">{tx("Dotation")}</th><th className="p-2">{tx("À commander")}</th></tr></thead>
                <tbody>
                  {stock.map((row) => (
                    <tr key={row.medication.id} className="border-t border-slate-100 dark:border-slate-800">
                      <td className="p-2 font-semibold">{txn(medName(row.medication))}</td>
                      <td className="p-2">{txn(row.usable)}</td>
                      <td className={`p-2 ${row.expired ? "font-semibold text-rose-600" : ""}`}>{txn(row.expired)}</td>
                      <td className="p-2 text-xs">{txn(row.lots.map((lot) => `${lot.batchNumber ?? "?"} (${lot.quantity}, ${day(lot.expiryDate)})`).join(" · "))}</td>
                      <td className="p-2">{canDotation ? <input type="number" min={0} className={`${input} w-24`} defaultValue={row.dotation ?? ""} onBlur={(event) => { const value = Number(event.target.value); if (event.target.value !== "" && value !== row.dotation) void act(() => setDotation(unitId, row.medication.id, value), "Dotation mise à jour."); }} /> : txn(row.dotation) ?? "—"}</td>
                      <td className="p-2">{row.toOrder ? <button className={ghost} onClick={() => addToCart(row.medication, row.toOrder ?? 1)}>+ {txn(row.toOrder)}</button> : "—"}</td>
                    </tr>
                  ))}
                  {!stock.length && <tr><td colSpan={6} className="p-4 text-center text-xs text-slate-500">{tx("Armoire vide : faites une demande à la pharmacie.")}</td></tr>}
                </tbody>
              </table>
            </div>
            {canDotation && <div className="mt-3 max-w-md"><p className="mb-1 text-xs text-slate-500">{tx("Ajouter un médicament à la dotation")}</p><MedicationPicker onPick={(med) => { const value = Number(window.prompt(tr("Dotation pour {0}", medName(med))) ?? ""); if (value > 0) void act(() => setDotation(unitId, med.id, value), "Dotation ajoutée."); }} /></div>}
          </Panel>

          {ward && (
            <div className="grid gap-4 lg:grid-cols-2">
              <Panel title={tx("Demande à la pharmacie")}>
                <MedicationPicker onPick={(med) => addToCart(med)} />
                <ul className="mt-2 space-y-1">{cart.map((item) => <li key={item.med.id} className="flex items-center gap-2 text-sm"><span className="flex-1">{txn(medName(item.med))}</span><input type="number" min={1} className={`${input} w-24`} value={item.quantity} onChange={(event) => setCart((current) => current.map((row) => row.med.id === item.med.id ? { ...row, quantity: Number(event.target.value) } : row))} /><button className={ghost} onClick={() => setCart((current) => current.filter((row) => row.med.id !== item.med.id))}>×</button></li>)}</ul>
                <button className={`${btn} mt-2`} disabled={!cart.length || !unitId} onClick={() => void act(() => requestRequisition(unitId, cart.map((item) => ({ medicationId: item.med.id, quantity: item.quantity }))), "Demande envoyée à la pharmacie.").then((ok) => ok && setCart([]))}>{tx("Envoyer la demande")}</button>
              </Panel>
              <Panel title={tx("Utiliser un médicament de l’armoire")} subtitle={tx("Sortie du lot qui périme le plus tôt ; un lot périmé n’est jamais utilisé.")}>
                <div className="grid gap-2">
                  <select className={input} value={consume.medicationId} onChange={(event) => setConsume({ ...consume, medicationId: event.target.value })}><option value="">{tx("Médicament…")}</option>{stock.filter((row) => row.usable > 0).map((row) => <option key={row.medication.id} value={row.medication.id}>{txn(medName(row.medication))} ({txn(row.usable)})</option>)}</select>
                  <input type="number" min={1} className={input} value={consume.quantity} onChange={(event) => setConsume({ ...consume, quantity: Number(event.target.value) })} />
                  {consume.patient ? <p className="text-sm">{tx("Patient :")} <b>{txn(consume.patient.lastName)} {txn(consume.patient.firstName)}</b> <button className={ghost} onClick={() => setConsume({ ...consume, patient: null })}>×</button></p> : <PatientSearch onPick={(patient) => setConsume({ ...consume, patient })} placeholder={tx("Patient (facultatif)")} />}
                  <button className={btn} disabled={!consume.medicationId || consume.quantity < 1} onClick={() => void act(() => consumeWardStock({ serviceUnitId: unitId, medicationId: consume.medicationId, quantity: consume.quantity, patientId: consume.patient?.id }), "Sortie d’armoire enregistrée.").then((ok) => ok && setConsume({ medicationId: "", quantity: 1, patient: null, note: "" }))}>{tx("Enregistrer")}</button>
                </div>
              </Panel>
            </div>
          )}
        </>
      )}

      {tab === "requisitions" && (
        <Panel title={tx("Demandes des services")}>
          <ul className="space-y-3">
            {requisitions.map((req) => (
              <li key={req.id} className="rounded-lg border border-slate-100 p-3 text-sm dark:border-slate-800">
                <p className="font-semibold">{txn(req.number)} · {txn(req.unitName)} · {txn(REQUISITION_STATUS[req.status]) ?? txn(req.status)} <span className="text-xs font-normal text-slate-500">{tx("demandée le")} {txn(when(req.requestedAt))}</span></p>
                <ul className="mt-1 space-y-1">
                  {req.lines.map((line) => (
                    <li key={line.id} className="flex flex-wrap items-center gap-2">
                      <span className="flex-1">{txn(medName(line.medication))} {tx("— demandé")} {txn(line.requested)}{req.status !== "DEMANDEE" ? tr(", servi {0}", line.served) : ""}{line.refusalReason ? ` (${line.refusalReason})` : ""}</span>
                      {pharmacist && req.status === "DEMANDEE" && <>
                        <input type="number" min={0} max={line.requested} className={`${input} w-20`} value={serving[line.id]?.served ?? line.requested} onChange={(event) => setServing({ ...serving, [line.id]: { served: Number(event.target.value), refusalReason: serving[line.id]?.refusalReason ?? "" } })} />
                        {(serving[line.id]?.served ?? line.requested) < line.requested && <input className={`${input} w-56`} placeholder={tx("Motif (rupture, non justifié…)")} value={serving[line.id]?.refusalReason ?? ""} onChange={(event) => setServing({ ...serving, [line.id]: { served: serving[line.id]?.served ?? line.requested, refusalReason: event.target.value } })} />}
                      </>}
                    </li>
                  ))}
                </ul>
                {pharmacist && req.status === "DEMANDEE" && <button className={`${btn} mt-2`} onClick={() => void act(() => serveRequisition(req.id, req.lines.map((line) => ({ lineId: line.id, served: serving[line.id]?.served ?? line.requested, refusalReason: serving[line.id]?.refusalReason || undefined }))), "Demande servie : stock central sorti (premier périmé, premier sorti).")}>{tx("Servir")}</button>}
                {ward && ["SERVIE", "PARTIELLE"].includes(req.status) && <button className={`${btn} mt-2`} onClick={() => void act(() => receiveRequisition(req.id), "Réception confirmée.")}>{tx("Confirmer la réception")}</button>}
              </li>
            ))}
            {!requisitions.length && <li className="text-sm text-slate-500">{tx("Aucune demande.")}</li>}
          </ul>
        </Panel>
      )}

      {tab === "returns" && oversight && (
        <>
          {pharmacist && (
            <div className="grid gap-4 lg:grid-cols-2">
              <Panel title={tx("Retour d’un patient (médicaments délivrés)")} subtitle={tx("Intact et non périmé : remis en stock (et remboursé si payé). Sinon : détruit.")}>
                <div className="flex gap-2"><input className={input} placeholder={tx("Nom du patient")} value={dispenseQuery} onChange={(event) => setDispenseQuery(event.target.value)} /><button className={ghost} onClick={() => void fetchReturnableDispenses(dispenseQuery).then(setDispenses).catch((caught) => setError(errorText(caught, "Recherche impossible.")))}>{tx("Chercher")}</button></div>
                <ul className="mt-2 space-y-3">
                  {dispenses.map((dispense) => (
                    <li key={dispense.id} className="rounded-lg border border-slate-100 p-2 text-sm dark:border-slate-800">
                      <p className="font-semibold">{txn(dispense.patient.lastName)} {txn(dispense.patient.firstName)} · {txn(when(dispense.dispensedAt))}</p>
                      {dispense.lines.map((line) => { const key = `${dispense.id}:${line.medication.id}`; const max = line.dispensed - line.returned; return (
                        <div key={key} className="mt-1 flex flex-wrap items-center gap-2">
                          <span className="flex-1">{txn(medName(line.medication))} {tx("· délivré")} {txn(line.dispensed)}{tx(", déjà rendu")} {txn(line.returned)}</span>
                          <input type="number" min={0} max={max} className={`${input} w-20`} value={returnLines[key]?.quantity ?? 0} onChange={(event) => setReturnLines({ ...returnLines, [key]: { quantity: Number(event.target.value), condition: returnLines[key]?.condition ?? "REINTEGRABLE" } })} />
                          <select className={`${input} w-40`} value={returnLines[key]?.condition ?? "REINTEGRABLE"} onChange={(event) => setReturnLines({ ...returnLines, [key]: { quantity: returnLines[key]?.quantity ?? 0, condition: event.target.value } })}><option value="REINTEGRABLE">{tx("Remis en stock")}</option><option value="A_DETRUIRE">{tx("À détruire")}</option></select>
                        </div>
                      ); })}
                      <label className="mt-1 flex items-center gap-2 text-xs"><input type="checkbox" checked={refund} onChange={(event) => setRefund(event.target.checked)} /> {tx("Demander le remboursement (lignes remises en stock)")}</label>
                      <button className={`${btn} mt-1`} onClick={() => { const lines = dispense.lines.map((line) => ({ medicationId: line.medication.id, ...(returnLines[`${dispense.id}:${line.medication.id}`] ?? { quantity: 0, condition: "REINTEGRABLE" }) })).filter((line) => line.quantity > 0); void act(() => returnFromDispense({ dispenseId: dispense.id, lines, refund }), "Retour enregistré.").then((ok) => ok && setDispenses([])); }}>{tx("Enregistrer le retour")}</button>
                    </li>
                  ))}
                </ul>
              </Panel>
              <Panel title={tx("Retour d’une armoire de service")} subtitle={tx("Médicaments en surplus ou périmés rapportés par le service sélectionné.")}>
                <ul className="space-y-1 text-sm">
                  {stock.flatMap((row) => row.lots.map((lot) => (
                    <li key={lot.lotId} className="flex flex-wrap items-center gap-2">
                      <span className="flex-1">{txn(medName(row.medication))} {tx("· lot")} {txn(lot.batchNumber) ?? "?"} ({txn(lot.quantity)}, {txn(day(lot.expiryDate))})</span>
                      <input type="number" min={0} max={lot.quantity} className={`${input} w-20`} value={wardReturn[lot.lotId]?.quantity ?? 0} onChange={(event) => setWardReturn({ ...wardReturn, [lot.lotId]: { quantity: Number(event.target.value), condition: wardReturn[lot.lotId]?.condition ?? "REINTEGRABLE" } })} />
                      <select className={`${input} w-40`} value={wardReturn[lot.lotId]?.condition ?? "REINTEGRABLE"} onChange={(event) => setWardReturn({ ...wardReturn, [lot.lotId]: { quantity: wardReturn[lot.lotId]?.quantity ?? 0, condition: event.target.value } })}><option value="REINTEGRABLE">{tx("Remis en stock")}</option><option value="A_DETRUIRE">{tx("À détruire")}</option></select>
                    </li>
                  )))}
                  {!stock.length && <li className="text-slate-500">{tx("Armoire vide.")}</li>}
                </ul>
                <button className={`${btn} mt-2`} disabled={!Object.values(wardReturn).some((line) => line.quantity > 0)} onClick={() => void act(() => returnFromWard({ serviceUnitId: unitId, lines: Object.entries(wardReturn).filter(([, line]) => line.quantity > 0).map(([lotId, line]) => ({ lotId, ...line })) }), "Retour d’armoire enregistré.").then((ok) => ok && setWardReturn({}))}>{tx("Enregistrer le retour")}</button>
              </Panel>
            </div>
          )}
          <Panel title={tx("Retours enregistrés")}>
            <ul className="divide-y divide-slate-100 text-sm dark:divide-slate-800">{returns.map((item) => <li key={item.id} className="py-2">{txn(item.number)} · {item.source === "DISPENSATION" ? tx("Patient") : tx("Service")} · {txn(when(item.receivedAt))} · {txn(item.lines.reduce((sum, line) => sum + line.quantity, 0))} {tx("unité(s)")}{Number(item.creditAmount) > 0 ? tr(" · avoir {0}{1}", fc(item.creditAmount), item.refundRequestId ? " (remboursement demandé)" : "") : ""}</li>)}{!returns.length && <li className="py-2 text-slate-500">{tx("Aucun retour.")}</li>}</ul>
          </Panel>
        </>
      )}

      {tab === "pv" && reference && (
        <>
          <Panel title={tx("Déclarer un effet indésirable")} subtitle={tx("Un effet grave est signalé aux pharmaciens et doit être transmis au centre national dans les délais (7 jours si décès ou menace vitale, 15 jours sinon).")}>
            <div className="grid gap-2 sm:grid-cols-2">
              {pv.patient ? <p className="text-sm">{tx("Patient :")} <b>{txn(pv.patient.lastName)} {txn(pv.patient.firstName)}</b> <button className={ghost} onClick={() => setPv({ ...pv, patient: null })}>×</button></p> : <PatientSearch onPick={(patient) => setPv({ ...pv, patient })} />}
              {pv.med ? <p className="text-sm">{tx("Médicament :")} <b>{txn(medName(pv.med))}</b> <button className={ghost} onClick={() => setPv({ ...pv, med: null })}>×</button></p> : <div className="grid gap-1"><MedicationPicker onPick={(med) => setPv({ ...pv, med })} /><input className={input} placeholder={tx("…ou nom du médicament suspecté")} value={pv.suspectedDrug} onChange={(event) => setPv({ ...pv, suspectedDrug: event.target.value })} /></div>}
              <input className={input} placeholder={tx("N° de lot (si connu)")} value={pv.lotNumber} onChange={(event) => setPv({ ...pv, lotNumber: event.target.value })} />
              <label className="text-xs text-slate-500">{tx("Survenue")}<input type="datetime-local" className={input} value={pv.onsetAt} onChange={(event) => setPv({ ...pv, onsetAt: event.target.value })} /></label>
              <textarea className={`${input} h-20 sm:col-span-2`} placeholder={tx("Description de l’effet (signes, intensité, chronologie)")} value={pv.reaction} onChange={(event) => setPv({ ...pv, reaction: event.target.value })} />
              <div className="flex flex-wrap gap-3 text-xs sm:col-span-2">{Object.entries(reference.seriousness).map(([key, label]) => <label key={key} className="flex items-center gap-1"><input type="checkbox" checked={pv.seriousness.includes(key)} onChange={(event) => setPv({ ...pv, seriousness: event.target.checked ? [...pv.seriousness, key] : pv.seriousness.filter((item) => item !== key) })} />{txn(label)}</label>)}</div>
              <select className={input} value={pv.outcome} onChange={(event) => setPv({ ...pv, outcome: event.target.value })}>{Object.entries(reference.outcomes).map(([key, label]) => <option key={key} value={key}>{tx("Évolution :")} {txn(label)}</option>)}</select>
              <select className={input} value={pv.actionTaken} onChange={(event) => setPv({ ...pv, actionTaken: event.target.value })}>{Object.entries(reference.actionsTaken).map(([key, label]) => <option key={key} value={key}>{txn(label)}</option>)}</select>
              <select className={input} value={pv.dechallenge} onChange={(event) => setPv({ ...pv, dechallenge: event.target.value })}><option value="">{tx("Amélioration à l’arrêt ?")}</option>{Object.entries(reference.challenge).map(([key, label]) => <option key={key} value={key}>{txn(label)}</option>)}</select>
              <input className={input} placeholder={tx("Autres médicaments pris")} value={pv.otherDrugs} onChange={(event) => setPv({ ...pv, otherDrugs: event.target.value })} />
            </div>
            <button className={`${btn} mt-2`} disabled={!pv.patient || (!pv.med && pv.suspectedDrug.trim().length < 2) || pv.reaction.trim().length < 10 || !pv.onsetAt} onClick={() => void act(() => declareReaction({ patientId: pv.patient?.id, medicationId: pv.med?.id, suspectedDrug: pv.med ? undefined : pv.suspectedDrug, lotNumber: pv.lotNumber || undefined, reaction: pv.reaction, onsetAt: new Date(pv.onsetAt).toISOString(), seriousness: pv.seriousness, outcome: pv.outcome, actionTaken: pv.actionTaken, dechallenge: pv.dechallenge || undefined, otherDrugs: pv.otherDrugs || undefined }), "Déclaration enregistrée.").then((ok) => ok && setPv({ ...pv, med: null, suspectedDrug: "", lotNumber: "", reaction: "", onsetAt: "", seriousness: [] }))}>{tx("Déclarer")}</button>
          </Panel>
          <Panel title={tx("Déclarations")}>
            <ul className="space-y-2">
              {reactions.map((item) => (
                <li key={item.id} className="rounded-lg border border-slate-100 p-3 text-sm dark:border-slate-800">
                  <p className="font-semibold">{txn(item.number)} · {txn(item.suspectedDrug)} · {txn(item.patient.lastName)} {txn(item.patient.firstName)} · {txn(PV_STATUS[item.status]) ?? txn(item.status)}{item.seriousness.length ? <span className="ml-1 rounded bg-rose-100 px-1 text-xs text-rose-700">{tx("grave")}</span> : null}</p>
                  <p className="text-xs text-slate-600 dark:text-slate-300">{txn(item.reaction)}</p>
                  <p className="text-xs text-slate-500">{tx("Survenue")} {txn(when(item.onsetAt))}{item.transmitBy ? tr(" · à transmettre avant le {0}", day(item.transmitBy)) : ""}{item.late ? <b className="text-rose-600"> {tx("· en retard")}</b> : ""}{item.causality ? tr(" · imputabilité : {0}", reference.causality[item.causality] ?? item.causality) : ""}{item.allergyId ? tx(" · allergie inscrite au dossier") : ""}{item.transmissionReference ? tr(" · réf. {0}", item.transmissionReference) : ""}</p>
                  {item.status === "DECLAREE" && (pharmacist || role("MEDICAL_DIRECTOR") || role("PHYSICIAN")) && (
                    <div className="mt-2 flex flex-wrap gap-2">{Object.entries(reference.causality).map(([key, label]) => <button key={key} className={ghost} onClick={() => { const note = window.prompt(tr("Imputabilité « {0} » — commentaire (facultatif)", label)) ?? undefined; const recordAllergy = ["CERTAIN", "PROBABLE"].includes(key) && window.confirm(tx("Inscrire ce médicament comme allergie / intolérance du patient ?")); void act(() => assessReaction(item.id, { causality: key, note, recordAllergy }), "Évaluation enregistrée."); }}>{txn(label)}</button>)}</div>
                  )}
                  {item.status === "EVALUEE" && pharmacist && <button className={`${btn} mt-2`} onClick={() => { const reference = window.prompt(tx("Référence de transmission au centre national de pharmacovigilance"))?.trim(); if (reference) void act(() => transmitReaction(item.id, reference), "Transmission enregistrée."); }}>{tx("Marquer transmise")}</button>}
                </li>
              ))}
              {!reactions.length && <li className="text-sm text-slate-500">{tx("Aucune déclaration.")}</li>}
            </ul>
          </Panel>
        </>
      )}
    </AdminPageShell>
  );
}
