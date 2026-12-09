import { useCallback, useEffect, useState } from "react";
import { ClipboardList, RefreshCw } from "lucide-react";
import PageMeta from "../../components/common/PageMeta";
import { AdminPageShell, Panel, StatCard } from "../Administration/adminUi";
import { apiFetch } from "../../config/api";
import { useAuth } from "../../context/AuthContext";
import { btn, day, errorText, fc, ghost, input, post, when } from "./ui";
import { appLocale, tx, txn } from "../../i18n";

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
    <AdminPageShell title={tx("Inventaire de la pharmacie")} subtitle={tx("Inventaire tournant ou de fin de période : quantité attendue par lot, quantité comptée, écart valorisé au prix d’achat. La validation par une seconde personne ajuste le stock et trace chaque écart.")}
      actions={<>{pharmacist && !counts.some((c) => c.status === "OPEN") && <button className={btn} onClick={() => void act(() => post("/operations/inventories", { note: `Inventaire du ${new Date().toLocaleDateString(appLocale())}` }), "Inventaire ouvert.")}><ClipboardList size={16} /> {tx("Ouvrir un inventaire")}</button>}<button className={ghost} onClick={() => void load()}><RefreshCw size={16} /></button></>}>
      <PageMeta title={tx("Inventaire de la pharmacie")} description={tx("Inventaire périodique")} />
      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{txn(error)}</p>}
      {message && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">{txn(message)}</p>}
      {detail && (
        <>
          <div className="grid gap-3 sm:grid-cols-4">
            <StatCard icon={<ClipboardList size={18} />} label={tx("Lots")} value={detail.lines.length} />
            <StatCard icon={<ClipboardList size={18} />} tone="blue" label={tx("Comptés")} value={detail.counted} />
            <StatCard icon={<ClipboardList size={18} />} tone="amber" label={tx("Lignes en écart")} value={detail.varianceLines} />
            <StatCard icon={<ClipboardList size={18} />} tone={detail.varianceValue < 0 ? "red" : "green"} label={tx("Écart valorisé")} value={fc(detail.varianceValue)} />
          </div>
          <Panel title={`${detail.note ?? "Inventaire"} — ${detail.status === "OPEN" ? "en cours" : `validé le ${when(detail.validatedAt)}`}`}>
            <input className={`${input} mb-2`} placeholder={tx("Filtrer par médicament")} value={filter} onChange={(e) => setFilter(e.target.value)} />
            <table className="w-full text-sm"><thead><tr className="text-left text-slate-500"><th>{tx("Médicament")}</th><th>{tx("Lot")}</th><th>{tx("Péremption")}</th><th>{tx("Attendu")}</th><th>{tx("Compté")}</th><th>{tx("Écart")}</th></tr></thead>
              <tbody>{lines.map((line) => (
                <tr key={line.id} className="border-t border-slate-100 dark:border-slate-800">
                  <td className="py-1">{txn(line.lot.medication.name)}</td><td>{txn(line.lot.batchNumber)}</td><td>{txn(day(line.lot.expiryDate))}</td><td>{txn(line.expected)}</td>
                  <td>{detail.status === "OPEN" && pharmacist ? <input className={`${input} w-24`} type="number" value={draft[line.id] ?? (line.counted ?? "")} onChange={(e) => setDraft({ ...draft, [line.id]: e.target.value })} onBlur={() => void save(line)} /> : txn(line.counted) ?? "—"}</td>
                  <td className={line.counted !== null && line.counted !== line.expected ? "font-semibold text-red-600" : ""}>{line.counted === null ? "" : line.counted - line.expected}</td>
                </tr>
              ))}</tbody></table>
            {detail.status === "OPEN" && detail.startedById !== currentUser?.id && <button className={`${btn} mt-3`} onClick={() => { if (window.confirm(tx("Valider l’inventaire et ajuster le stock ?"))) void act(() => post(`/operations/inventories/${detail.id}/validate`), "Inventaire validé, stock ajusté."); }}>{tx("Valider l’inventaire")}</button>}
          </Panel>
        </>
      )}
      <Panel title={tx("Inventaires précédents")}>
        {counts.map((count) => <button key={count.id} className="block text-left text-sm underline" onClick={() => void apiFetch<Detail>(`/operations/inventories/${count.id}`).then(setDetail)}>{txn(when(count.startedAt))} · {txn(count.note) ?? tx("Inventaire")} · {count.status === "OPEN" ? tx("en cours") : tx("validé")} · {txn(count._count?.lines) ?? 0} {tx("lots")}</button>)}
      </Panel>
    </AdminPageShell>
  );
}
