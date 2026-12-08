import { useCallback, useEffect, useState } from "react";
import { ClipboardList, RefreshCw } from "lucide-react";
import PageMeta from "../../components/common/PageMeta";
import { AdminPageShell, Panel, StatCard } from "../Administration/adminUi";
import { apiFetch } from "../../config/api";
import { useAuth } from "../../context/AuthContext";
import { btn, day, errorText, fc, ghost, input, post, when } from "./ui";

type Line = { id: string; lotId: string; expected: number; counted: number | null; lot: { batchNumber: string; expiryDate: string | null; purchasePrice: string | null; medication: { name: string } } };
type Count = { id: string; status: string; note: string | null; startedAt: string; validatedAt: string | null; startedById: string; _count?: { lines: number } };
type Detail = Count & { lines: Line[]; counted: number; varianceValue: number; varianceLines: number };

/** Inventaire périodique de la pharmacie : comptage lot par lot, écarts valorisés, validation par une seconde personne. */
export default function InventairePharmacie() {
  const { currentUser } = useAuth();
  const pharmacist = currentUser?.primaryRole === "PHARMACIST";
  const [counts, setCounts] = useState<Count[]>([]);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [filter, setFilter] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      const list = await apiFetch<Count[]>("/operations/inventories"); setCounts(list);
      const current = detail?.id ?? list.find((c) => c.status === "OPEN")?.id;
      if (current) setDetail(await apiFetch<Detail>(`/operations/inventories/${current}`));
      setError(null);
    } catch (caught) { setError(errorText(caught, "Chargement impossible.")); }
  }, [detail?.id]);
  useEffect(() => { void load(); }, [load]);
  const act = async (work: () => Promise<unknown>, done: string) => { try { await work(); setMessage(done); setError(null); await load(); } catch (caught) { setError(errorText(caught, "Action impossible.")); } };
  const save = async (line: Line) => { const value = draft[line.id]; if (value === undefined || value === "") return; await act(() => post(`/operations/inventories/${detail?.id}/lines/${line.id}`, { counted: Number(value) }), "Comptage enregistré."); };
  const lines = (detail?.lines ?? []).filter((line) => line.lot.medication.name.toLowerCase().includes(filter.toLowerCase()));

  return (
    <AdminPageShell title="Inventaire de la pharmacie" subtitle="Inventaire tournant ou de fin de période : quantité attendue par lot, quantité comptée, écart valorisé au prix d’achat. La validation par une seconde personne ajuste le stock et trace chaque écart."
      actions={<>{pharmacist && !counts.some((c) => c.status === "OPEN") && <button className={btn} onClick={() => void act(() => post("/operations/inventories", { note: `Inventaire du ${new Date().toLocaleDateString("fr-FR")}` }), "Inventaire ouvert.")}><ClipboardList size={16} /> Ouvrir un inventaire</button>}<button className={ghost} onClick={() => void load()}><RefreshCw size={16} /></button></>}>
      <PageMeta title="Inventaire de la pharmacie" description="Inventaire périodique" />
      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {message && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">{message}</p>}
      {detail && (
        <>
          <div className="grid gap-3 sm:grid-cols-4">
            <StatCard icon={<ClipboardList size={18} />} label="Lots" value={detail.lines.length} />
            <StatCard icon={<ClipboardList size={18} />} tone="blue" label="Comptés" value={detail.counted} />
            <StatCard icon={<ClipboardList size={18} />} tone="amber" label="Lignes en écart" value={detail.varianceLines} />
            <StatCard icon={<ClipboardList size={18} />} tone={detail.varianceValue < 0 ? "red" : "green"} label="Écart valorisé" value={fc(detail.varianceValue)} />
          </div>
          <Panel title={`${detail.note ?? "Inventaire"} — ${detail.status === "OPEN" ? "en cours" : `validé le ${when(detail.validatedAt)}`}`}>
            <input className={`${input} mb-2`} placeholder="Filtrer par médicament" value={filter} onChange={(e) => setFilter(e.target.value)} />
            <table className="w-full text-sm"><thead><tr className="text-left text-slate-500"><th>Médicament</th><th>Lot</th><th>Péremption</th><th>Attendu</th><th>Compté</th><th>Écart</th></tr></thead>
              <tbody>{lines.map((line) => (
                <tr key={line.id} className="border-t border-slate-100 dark:border-slate-800">
                  <td className="py-1">{line.lot.medication.name}</td><td>{line.lot.batchNumber}</td><td>{day(line.lot.expiryDate)}</td><td>{line.expected}</td>
                  <td>{detail.status === "OPEN" && pharmacist ? <input className={`${input} w-24`} type="number" value={draft[line.id] ?? (line.counted ?? "")} onChange={(e) => setDraft({ ...draft, [line.id]: e.target.value })} onBlur={() => void save(line)} /> : line.counted ?? "—"}</td>
                  <td className={line.counted !== null && line.counted !== line.expected ? "font-semibold text-red-600" : ""}>{line.counted === null ? "" : line.counted - line.expected}</td>
                </tr>
              ))}</tbody></table>
            {detail.status === "OPEN" && detail.startedById !== currentUser?.id && <button className={`${btn} mt-3`} onClick={() => { if (window.confirm("Valider l’inventaire et ajuster le stock ?")) void act(() => post(`/operations/inventories/${detail.id}/validate`), "Inventaire validé, stock ajusté."); }}>Valider l’inventaire</button>}
          </Panel>
        </>
      )}
      <Panel title="Inventaires précédents">
        {counts.map((count) => <button key={count.id} className="block text-left text-sm underline" onClick={() => void apiFetch<Detail>(`/operations/inventories/${count.id}`).then(setDetail)}>{when(count.startedAt)} · {count.note ?? "Inventaire"} · {count.status === "OPEN" ? "en cours" : "validé"} · {count._count?.lines ?? 0} lots</button>)}
      </Panel>
    </AdminPageShell>
  );
}
