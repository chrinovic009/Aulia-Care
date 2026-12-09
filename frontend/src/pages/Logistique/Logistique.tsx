import { useCallback, useEffect, useState } from "react";
import { Plus, RefreshCw, Wrench } from "lucide-react";
import PageMeta from "../../components/common/PageMeta";
import { AdminPageShell, Panel, StatCard } from "../Administration/adminUi";
import { apiFetch } from "../../config/api";
import { useAuth } from "../../context/AuthContext";
import { btn, day, errorText, fc, ghost, input, post, when } from "./ui";
import { tr, tx, txn } from "../../i18n";

type Ticket = { id: string; kind: string; description: string; status: string; priority: string; reportedAt: string };
type Equipment = { id: string; name: string; category: string; serialNumber: string | null; location: string | null; status: string; nextMaintenanceAt: string | null; maintenanceOverdue: boolean; tickets: Ticket[] };
const CATEGORIES: Record<string, string> = { BIOMEDICAL: "Biomédical", VEHICULE: "Véhicule", INFORMATIQUE: "Informatique", MOBILIER: "Mobilier", ENERGIE: "Énergie (groupe, onduleur…)", GENERAL: "Général" };
const STATUS: Record<string, string> = { IN_SERVICE: "En service", BROKEN: "En panne", IN_REPAIR: "En réparation", RETIRED: "Réformé" };

/** Logistique générale et maintenance biomédicale ; tarif des ambulances. */
export default function Logistique() {
  const { currentUser } = useAuth();
  const manager = ["ADMIN", "SUPER_ADMIN", "MEDICAL_DIRECTOR"].includes(currentUser?.primaryRole ?? "");
  const [items, setItems] = useState<Equipment[]>([]);
  const [form, setForm] = useState({ name: "", category: "BIOMEDICAL", serialNumber: "", location: "", maintenanceIntervalDays: "" });
  const [tariff, setTariff] = useState({ baseFee: "", perKm: "", includedKm: "", nightSurchargePct: "" });
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setItems(await apiFetch<Equipment[]>("/operations/equipment"));
      if (manager) { const t = await apiFetch<Record<string, number>>("/operations/ambulance/tariff"); setTariff({ baseFee: String(t.baseFee), perKm: String(t.perKm), includedKm: String(t.includedKm), nightSurchargePct: String(t.nightSurchargePct) }); }
      setError(null);
    } catch (caught) { setError(errorText(caught, "Chargement impossible.")); }
  }, [manager]);
  useEffect(() => { void load(); }, [load]);
  const act = async (work: () => Promise<unknown>, done: string) => { try { await work(); setMessage(done); setError(null); await load(); } catch (caught) { setError(errorText(caught, "Action impossible.")); } };
  const reportIssue = (item: Equipment) => { const description = window.prompt(tr("Panne ou besoin sur « {0} » :", item.name)); if (description) void act(() => post(`/operations/equipment/${item.id}/tickets`, { kind: "CORRECTIVE", description, priority: window.confirm(tx("Panne bloquante (urgente) ?")) ? "URGENTE" : "NORMAL" }), "Signalement transmis à la maintenance."); };
  const close = (ticket: Ticket) => { const resolution = window.prompt(tx("Intervention réalisée :")); if (!resolution) return; const cost = window.prompt(tx("Coût (FC), facultatif :")) ?? ""; void act(() => post(`/operations/tickets/${ticket.id}/close`, { resolution, cost: cost ? Number(cost) : undefined }), "Intervention clôturée."); };
  const open = items.flatMap((item) => item.tickets);

  return (
    <AdminPageShell title={tx("Logistique et maintenance")} subtitle={tx("Inventaire du matériel (biomédical, véhicules, informatique, énergie), maintenance préventive planifiée et pannes signalées par les services.")}
      actions={<button className={ghost} onClick={() => void load()}><RefreshCw size={16} /></button>}>
      <PageMeta title={tx("Logistique et maintenance")} description={tx("Matériel et maintenance")} />
      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{txn(error)}</p>}
      {message && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">{txn(message)}</p>}
      <div className="grid gap-3 sm:grid-cols-4">
        <StatCard icon={<Wrench size={18} />} label={tx("Matériels")} value={items.length} />
        <StatCard icon={<Wrench size={18} />} tone="red" label={tx("En panne")} value={items.filter((i) => i.status === "BROKEN").length} />
        <StatCard icon={<Wrench size={18} />} tone="amber" label={tx("Maintenance en retard")} value={items.filter((i) => i.maintenanceOverdue).length} />
        <StatCard icon={<Wrench size={18} />} tone="blue" label={tx("Interventions ouvertes")} value={open.length} />
      </div>
      {manager && (
        <Panel title={tx("Ajouter un matériel")}>
          <div className="grid gap-2 sm:grid-cols-6">
            <input className={`${input} sm:col-span-2`} placeholder={tx("Désignation")} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            <select className={input} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>{Object.entries(CATEGORIES).map(([k, v]) => <option key={k} value={k}>{txn(v)}</option>)}</select>
            <input className={input} placeholder={tx("N° de série")} value={form.serialNumber} onChange={(e) => setForm({ ...form, serialNumber: e.target.value })} />
            <input className={input} placeholder={tx("Emplacement")} value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} />
            <input className={input} type="number" placeholder={tx("Maintenance tous les (jours)")} value={form.maintenanceIntervalDays} onChange={(e) => setForm({ ...form, maintenanceIntervalDays: e.target.value })} />
          </div>
          <button className={`${btn} mt-2`} disabled={!form.name} onClick={() => void act(() => post("/operations/equipment", { ...form, maintenanceIntervalDays: form.maintenanceIntervalDays ? Number(form.maintenanceIntervalDays) : undefined }), "Matériel ajouté.").then(() => setForm({ ...form, name: "", serialNumber: "" }))}><Plus size={16} /> {tx("Ajouter")}</button>
        </Panel>
      )}
      <Panel title={tx("Matériel")}>
        <table className="w-full text-sm"><thead><tr className="text-left text-slate-500"><th>{tx("Désignation")}</th><th>{tx("Catégorie")}</th><th>{tx("Emplacement")}</th><th>{tx("Statut")}</th><th>{tx("Prochaine maintenance")}</th><th /></tr></thead>
          <tbody>{items.map((item) => (
            <tr key={item.id} className="border-t border-slate-100 dark:border-slate-800">
              <td className="py-1 font-medium">{txn(item.name)}{item.serialNumber ? <span className="block text-xs text-slate-500">{tx("S/N")} {txn(item.serialNumber)}</span> : null}</td><td>{txn(CATEGORIES[item.category]) ?? txn(item.category)}</td><td>{txn(item.location) ?? "—"}</td>
              <td className={item.status === "BROKEN" ? "text-red-600" : ""}>{txn(STATUS[item.status]) ?? txn(item.status)}</td><td className={item.maintenanceOverdue ? "font-semibold text-amber-600" : ""}>{txn(day(item.nextMaintenanceAt))}</td>
              <td><button className={ghost} onClick={() => reportIssue(item)}>{tx("Signaler")}</button></td>
            </tr>
          ))}</tbody></table>
      </Panel>
      <Panel title={tx("Interventions ouvertes")}>
        {open.length ? open.map((ticket) => (
          <div key={ticket.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 py-2 text-sm last:border-0">
            <span><b>{txn(items.find((i) => i.tickets.some((t) => t.id === ticket.id))?.name)}</b> · {ticket.kind === "PREVENTIVE" ? tx("Préventive") : tx("Corrective")} · {txn(ticket.priority)} · {txn(ticket.description)} · {txn(when(ticket.reportedAt))}</span>
            {manager && <button className={btn} onClick={() => close(ticket)}>{tx("Clôturer")}</button>}
          </div>
        )) : <p className="text-sm text-slate-500">{tx("Aucune intervention en attente.")}</p>}
      </Panel>
      {manager && (
        <Panel title={tx("Tarif du transport en ambulance")}>
          <div className="grid gap-2 sm:grid-cols-4">
            <label className="text-sm">{tx("Forfait de base (FC)")}<input className={input} type="number" value={tariff.baseFee} onChange={(e) => setTariff({ ...tariff, baseFee: e.target.value })} /></label>
            <label className="text-sm">{tx("Par km (FC)")}<input className={input} type="number" value={tariff.perKm} onChange={(e) => setTariff({ ...tariff, perKm: e.target.value })} /></label>
            <label className="text-sm">{tx("Km inclus")}<input className={input} type="number" value={tariff.includedKm} onChange={(e) => setTariff({ ...tariff, includedKm: e.target.value })} /></label>
            <label className="text-sm">{tx("Majoration nuit / urgence (%)")}<input className={input} type="number" value={tariff.nightSurchargePct} onChange={(e) => setTariff({ ...tariff, nightSurchargePct: e.target.value })} /></label>
          </div>
          <button className={`${btn} mt-2`} onClick={() => void act(() => post("/operations/ambulance/tariff", Object.fromEntries(Object.entries(tariff).map(([k, v]) => [k, Number(v || 0)])), "PUT"), `Tarif enregistré (ex. 10 km : ${fc(Number(tariff.baseFee || 0) + Math.max(0, 10 - Number(tariff.includedKm || 0)) * Number(tariff.perKm || 0))}).`)}>{tx("Enregistrer")}</button>
        </Panel>
      )}
    </AdminPageShell>
  );
}
