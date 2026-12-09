import { useCallback, useEffect, useState } from "react";
import { ChevronDown, ChevronRight, History, Pencil, Plus, Power, RotateCcw } from "lucide-react";
import { Modal } from "../../components/ui/modal";
import { createOffering, fetchOfferingPrices, fetchOfferingTree, money, updateOffering, type OfferingNode, type OfferingPrice, type OfferingTree } from "../../api/careOfferings";
import OfferingForm from "./OfferingForm";
import { appLocale, tr, tx, txn } from "../../i18n";

type Editing = { mode: "create"; parent: OfferingNode | null } | { mode: "edit"; node: OfferingNode } | null;
const LEVEL_TONE = ["border-teal-400", "border-sky-400", "border-violet-400", "border-amber-400", "border-rose-400"];

/** The unit's tree: services, sub-services and their prices, built by the unit's responsable. */
export default function OfferingTreeEditor({ unitId, onChanged }: { unitId: string; onChanged: () => void }) {
  const [tree, setTree] = useState<OfferingTree | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<Editing>(null);
  const [history, setHistory] = useState<{ node: OfferingNode; prices: OfferingPrice[] } | null>(null);
  const [showInactive, setShowInactive] = useState(false);

  const load = useCallback(async () => {
    try {
      setTree(await fetchOfferingTree(unitId));
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Services indisponibles.");
    }
  }, [unitId]);

  useEffect(() => { setTree(null); setEditing(null); void load(); }, [load]);

  const refresh = async () => { setEditing(null); await load(); onChanged(); };
  const toggle = (id: string) => setCollapsed((current) => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const openHistory = async (node: OfferingNode) => setHistory({ node, prices: await fetchOfferingPrices(node.id).catch(() => []) });
  const setActive = async (node: OfferingNode, active: boolean) => {
    try { await updateOffering(node.id, { active }); await refresh(); } catch (caught) { setError(caught instanceof Error ? caught.message : "Action impossible."); }
  };

  if (error && !tree) return <p className="rounded-2xl bg-rose-50 p-4 text-sm text-rose-700 dark:bg-rose-500/10 dark:text-rose-200">{txn(error)}</p>;
  if (!tree) return <p className="p-6 text-sm text-slate-500">{tx("Chargement des services…")}</p>;
  const canManage = tree.canManage;

  const renderNode = (node: OfferingNode): React.ReactNode => {
    if (!showInactive && !node.active) return null;
    const open = !collapsed.has(node.id);
    const hasChildren = node.children.some((child) => showInactive || child.active);
    const isEditing = editing?.mode === "edit" && editing.node.id === node.id;
    const adding = editing?.mode === "create" && editing.parent?.id === node.id;
    return (
      <li key={node.id}>
        {isEditing ? (
          <OfferingForm initial={node} onCancel={() => setEditing(null)} onSubmit={async (draft) => { await updateOffering(node.id, draft); await refresh(); }} />
        ) : (
          <div className={`group flex flex-wrap items-center gap-2 rounded-xl border-l-4 bg-white px-3 py-2.5 shadow-sm ring-1 ring-slate-200/70 transition hover:ring-teal-300 dark:bg-slate-950/60 dark:ring-slate-800 ${LEVEL_TONE[(node.depth - 1) % LEVEL_TONE.length]} ${node.active ? "" : "opacity-60"}`}>
            <button type="button" onClick={() => toggle(node.id)} disabled={!hasChildren} className="flex h-6 w-6 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 disabled:opacity-30 dark:hover:bg-slate-800" aria-label={open ? tx("Replier") : tx("Déplier")}>
              {hasChildren ? (open ? <ChevronDown size={15} /> : <ChevronRight size={15} />) : <span className="h-1.5 w-1.5 rounded-full bg-slate-300" />}
            </button>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                {txn(node.name)}
                {node.code && <span className="ml-2 rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">{txn(node.code)}</span>}
                {!node.active && <span className="ml-2 rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-medium text-slate-600">{tx("Inactif")}</span>}
              </p>
              {node.description && <p className="truncate text-xs text-slate-500 dark:text-slate-400">{txn(node.description)}</p>}
            </div>
            <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${node.price === null ? "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400" : "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-200 dark:ring-emerald-500/30"}`}>{txn(money(node.price))}</span>
            {canManage && (
              <div className="flex items-center gap-1">
                {node.active && node.depth < tree.maxDepth && <button type="button" onClick={() => { setEditing({ mode: "create", parent: node }); setCollapsed((current) => { const next = new Set(current); next.delete(node.id); return next; }); }} className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-semibold text-teal-700 hover:bg-teal-50 dark:text-teal-300 dark:hover:bg-teal-500/10" title={tx("Ajouter un sous-service")}><Plus size={14} /> {tx("Sous-service")}</button>}
                <button type="button" onClick={() => setEditing({ mode: "edit", node })} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" title={tx("Modifier")}><Pencil size={14} /></button>
                <button type="button" onClick={() => void openHistory(node)} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" title={tx("Historique des prix")}><History size={14} /></button>
                <button type="button" onClick={() => void setActive(node, !node.active)} className={`rounded-lg p-1.5 ${node.active ? "text-rose-500 hover:bg-rose-50" : "text-emerald-600 hover:bg-emerald-50"}`} title={node.active ? tx("Désactiver (plus facturable)") : tx("Réactiver")}>{node.active ? <Power size={14} /> : <RotateCcw size={14} />}</button>
              </div>
            )}
          </div>
        )}
        {(open || adding) && (hasChildren || adding) && (
          <ul className="ml-4 mt-2 space-y-2 border-l border-dashed border-slate-200 pl-4 dark:border-slate-800">
            {adding && <li><OfferingForm parentLabel={node.name} onCancel={() => setEditing(null)} onSubmit={async (draft) => { await createOffering(unitId, { ...draft, parentId: node.id }); await refresh(); }} /></li>}
            {open && node.children.map(renderNode)}
          </ul>
        )}
      </li>
    );
  };

  const all = (nodes: OfferingNode[]): OfferingNode[] => nodes.flatMap((node) => [node, ...all(node.children)]);
  const flat = all(tree.items);
  const billable = flat.filter((node) => node.billable).length;
  const inactive = flat.filter((node) => !node.active).length;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2 text-xs">
          <span className="rounded-full bg-slate-100 px-2.5 py-1 font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">{flat.filter((node) => node.active).length} {tx("service(s)")}</span>
          <span className="rounded-full bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-200">{txn(billable)} {tx("facturable(s)")}</span>
          {inactive > 0 && <button type="button" onClick={() => setShowInactive((value) => !value)} className="rounded-full bg-slate-100 px-2.5 py-1 font-semibold text-slate-500 dark:bg-slate-800">{showInactive ? tx("Masquer") : tx("Voir")} {txn(inactive)} {tx("inactif(s)")}</button>}
        </div>
        {canManage && <button type="button" onClick={() => setEditing({ mode: "create", parent: null })} className="inline-flex items-center gap-1.5 rounded-xl bg-aulia-navy px-3.5 py-2 text-sm font-semibold text-white"><Plus size={16} /> {tx("Service")}</button>}
      </div>
      {error && <p className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:bg-rose-500/10 dark:text-rose-200">{txn(error)}</p>}
      {editing?.mode === "create" && !editing.parent && <OfferingForm onCancel={() => setEditing(null)} onSubmit={async (draft) => { await createOffering(unitId, draft); await refresh(); }} />}
      {tree.items.length ? <ul className="space-y-2">{tree.items.map(renderNode)}</ul> : (
        <div className="rounded-2xl border border-dashed border-slate-300 p-8 text-center dark:border-slate-700">
          <p className="text-sm font-semibold text-slate-800 dark:text-white">{tx("Aucun service encore")}</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">{canManage ? tx("Commencez par les grands services de l’unité (ex. Chirurgie viscérale et digestive), puis ajoutez leurs sous-services et leurs prix.") : tx("Le responsable de l’unité n’a pas encore créé ses services.")}</p>
        </div>
      )}
      <Modal isOpen={Boolean(history)} onClose={() => setHistory(null)} className="max-w-lg p-0">
        <div className="p-6">
          <h3 className="text-lg font-semibold text-slate-900 dark:text-white">{tx("Historique des prix")}</h3>
          <p className="mt-1 text-sm text-slate-500">{txn(history?.node.path.join(" › "))}</p>
          <ul className="mt-4 space-y-2">
            {history?.prices.map((price) => (
              <li key={price.id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 px-3 py-2.5 text-sm dark:border-slate-800">
                <span className="font-semibold text-slate-900 dark:text-white">{txn(money(price.amount))}</span>
                <span className="text-right text-xs text-slate-500">{tx("du")} {txn(new Date(price.startsAt).toLocaleString(appLocale()))}{price.endsAt ? tr(" au {0}", new Date(price.endsAt).toLocaleString(appLocale())) : tx(" · en vigueur")}{price.setBy ? ` · ${price.setBy}` : ""}</span>
              </li>
            ))}
            {history && !history.prices.length && <li className="text-sm text-slate-500">{tx("Aucun prix fixé pour l’instant.")}</li>}
          </ul>
        </div>
      </Modal>
    </div>
  );
}
