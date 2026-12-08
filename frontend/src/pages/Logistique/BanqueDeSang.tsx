import { useCallback, useEffect, useState } from "react";
import { Droplets, RefreshCw } from "lucide-react";
import PageMeta from "../../components/common/PageMeta";
import { AdminPageShell, Panel, StatCard } from "../Administration/adminUi";
import { apiFetch } from "../../config/api";
import { useAuth } from "../../context/AuthContext";
import { PatientSearch } from "../Unites/shared";
import { btn, day, errorText, ghost, input, post } from "./ui";

type Bag = { id: string; bagNumber: string; product: string; bloodGroup: string; volumeMl: number | null; source: string | null; expiresAt: string; status: string; reservedForPatientId: string | null; expired: boolean; expiresSoon: boolean };
const GROUPS = ["O-", "O+", "A-", "A+", "B-", "B+", "AB-", "AB+"];
const PRODUCTS: Record<string, string> = { CGR: "Globules rouges", SANG_TOTAL: "Sang total", PFC: "Plasma frais congelé", PLAQUETTES: "Plaquettes" };

/** Banque de sang : stock par groupe et produit, réception, réservation, destruction ; la pose de transfusion consomme la poche. */
export default function BanqueDeSang() {
  const { currentUser } = useAuth();
  const labo = ["LAB_MANAGER", "LAB_TECHNICIAN"].includes(currentUser?.primaryRole ?? "");
  const [data, setData] = useState<{ bags: Bag[]; stock: Record<string, Record<string, number>> } | null>(null);
  const [form, setForm] = useState({ bagNumber: "", product: "CGR", bloodGroup: "O+", volumeMl: "", source: "CNTS", expiresAt: "" });
  const [reserving, setReserving] = useState<Bag | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => { try { setData(await apiFetch("/operations/blood-bank")); setError(null); } catch (caught) { setError(errorText(caught, "Chargement impossible.")); } }, []);
  useEffect(() => { void load(); }, [load]);
  const act = async (work: () => Promise<unknown>) => { try { await work(); setError(null); await load(); } catch (caught) { setError(errorText(caught, "Action impossible.")); } };

  return (
    <AdminPageShell title="Banque de sang" subtitle="Poches reçues (CNTS, dons), stock disponible par groupe, réservations nominatives, destructions motivées. Une poche du stock ne peut être posée que si son groupe et son produit correspondent." actions={<button className={ghost} onClick={() => void load()}><RefreshCw size={16} /></button>}>
      <PageMeta title="Banque de sang" description="Stock de produits sanguins" />
      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {data && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {Object.entries(PRODUCTS).map(([product, label]) => <StatCard key={product} icon={<Droplets size={18} />} tone="red" label={label} value={Object.values(data.stock[product] ?? {}).reduce((a, b) => a + b, 0)} hint={GROUPS.filter((g) => data.stock[product]?.[g]).map((g) => `${g}: ${data.stock[product][g]}`).join(" · ") || "aucune poche"} />)}
        </div>
      )}
      {labo && (
        <Panel title="Réceptionner une poche">
          <div className="grid gap-2 sm:grid-cols-6">
            <input className={input} placeholder="N° de poche" value={form.bagNumber} onChange={(e) => setForm({ ...form, bagNumber: e.target.value })} />
            <select className={input} value={form.product} onChange={(e) => setForm({ ...form, product: e.target.value })}>{Object.entries(PRODUCTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
            <select className={input} value={form.bloodGroup} onChange={(e) => setForm({ ...form, bloodGroup: e.target.value })}>{GROUPS.map((g) => <option key={g}>{g}</option>)}</select>
            <input className={input} type="number" placeholder="Volume (ml)" value={form.volumeMl} onChange={(e) => setForm({ ...form, volumeMl: e.target.value })} />
            <input className={input} placeholder="Provenance" value={form.source} onChange={(e) => setForm({ ...form, source: e.target.value })} />
            <input className={input} type="date" title="Péremption" value={form.expiresAt} onChange={(e) => setForm({ ...form, expiresAt: e.target.value })} />
          </div>
          <button className={`${btn} mt-2`} disabled={!form.bagNumber || !form.expiresAt} onClick={() => void act(() => post("/operations/blood-bank", { ...form, volumeMl: form.volumeMl ? Number(form.volumeMl) : undefined, expiresAt: new Date(`${form.expiresAt}T23:59:00`).toISOString() })).then(() => setForm({ ...form, bagNumber: "" }))}>Enregistrer</button>
        </Panel>
      )}
      {reserving && <Panel title={`Réserver la poche ${reserving.bagNumber} pour…`}><PatientSearch onPick={(p) => void act(() => post(`/operations/blood-bank/${reserving.id}`, { action: "RESERVE", patientId: p.id })).then(() => setReserving(null))} /></Panel>}
      <Panel title="Poches en stock">
        <table className="w-full text-sm"><thead><tr className="text-left text-slate-500"><th>Poche</th><th>Produit</th><th>Groupe</th><th>Péremption</th><th>Statut</th><th /></tr></thead>
          <tbody>{data?.bags.map((bag) => (
            <tr key={bag.id} className={`border-t border-slate-100 dark:border-slate-800 ${bag.expired ? "bg-red-50/60" : bag.expiresSoon ? "bg-amber-50/60" : ""}`}>
              <td className="py-1 font-mono">{bag.bagNumber}</td><td>{PRODUCTS[bag.product] ?? bag.product}</td><td className="font-semibold">{bag.bloodGroup}</td><td>{day(bag.expiresAt)}{bag.expired ? " — périmée" : bag.expiresSoon ? " — < 3 j" : ""}</td><td>{bag.status === "RESERVED" ? "Réservée" : "Disponible"}</td>
              <td className="flex gap-1 py-1">{labo && <>{bag.status === "AVAILABLE" ? <button className={ghost} onClick={() => setReserving(bag)}>Réserver</button> : <button className={ghost} onClick={() => void act(() => post(`/operations/blood-bank/${bag.id}`, { action: "RELEASE" }))}>Libérer</button>}
                <button className={ghost} onClick={() => { const reason = window.prompt("Motif de destruction :", bag.expired ? "Péremption" : ""); if (reason) void act(() => post(`/operations/blood-bank/${bag.id}`, { action: "DISCARD", reason })); }}>Détruire</button></>}</td>
            </tr>
          ))}</tbody></table>
      </Panel>
    </AdminPageShell>
  );
}
