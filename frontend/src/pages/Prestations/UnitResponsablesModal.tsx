import { useEffect, useMemo, useState } from "react";
import { Check } from "lucide-react";
import { Modal } from "../../components/ui/modal";
import { fetchResponsableCandidates, setUnitResponsables, type OfferingUnit } from "../../api/careOfferings";
import { field } from "./OfferingForm";
import { tx, txn } from "../../i18n";

/** The administration names who runs a unit (and so builds its services and prices). */
export default function UnitResponsablesModal({ unit, onClose, onSaved }: { unit: OfferingUnit | null; onClose: () => void; onSaved: () => void }) {
  const [candidates, setCandidates] = useState<Array<{ id: string; name: string | null; role: string | null }>>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!unit) return;
    setSelected(unit.responsables.map((person) => person.id));
    setQuery("");
    setError(null);
    fetchResponsableCandidates().then(setCandidates).catch(() => setCandidates([]));
  }, [unit]);

  const visible = useMemo(() => {
    const term = query.trim().toLowerCase();
    return candidates.filter((person) => !term || `${person.name ?? ""} ${person.role ?? ""}`.toLowerCase().includes(term));
  }, [candidates, query]);

  const save = async () => {
    if (!unit) return;
    setBusy(true);
    setError(null);
    try { await setUnitResponsables(unit.id, selected); onSaved(); onClose(); } catch (caught) { setError(caught instanceof Error ? caught.message : "Enregistrement impossible."); } finally { setBusy(false); }
  };

  return (
    <Modal isOpen={Boolean(unit)} onClose={onClose} className="max-w-lg p-0">
      <div className="p-6">
        <h3 className="text-lg font-semibold text-slate-900 dark:text-white">{tx("Responsable de l’unité")}</h3>
        <p className="mt-1 text-sm text-slate-500">{txn(unit?.department.name)} — {txn(unit?.name)}{tx(". Le responsable crée les services, sous-services et prix de son unité.")}</p>
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={tx("Rechercher un membre du personnel")} className={`${field} mt-4 h-11`} />
        <ul className="mt-3 max-h-72 space-y-1 overflow-y-auto pr-1">
          {visible.map((person) => {
            const checked = selected.includes(person.id);
            return (
              <li key={person.id}>
                <button type="button" onClick={() => setSelected((current) => (checked ? current.filter((id) => id !== person.id) : [...current, person.id].slice(0, 5)))}
                  className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm ${checked ? "bg-teal-50 ring-1 ring-teal-300 dark:bg-teal-500/10" : "hover:bg-slate-50 dark:hover:bg-slate-900"}`}>
                  <span><span className="font-medium text-slate-900 dark:text-white">{txn(person.name) || "—"}</span> <span className="text-xs text-slate-500">{txn(person.role)}</span></span>
                  {checked && <Check size={16} className="text-teal-600" />}
                </button>
              </li>
            );
          })}
        </ul>
        {error && <p className="mt-3 text-sm text-rose-600">{txn(error)}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200">{tx("Annuler")}</button>
          <button type="button" onClick={() => void save()} disabled={busy} className="rounded-xl bg-aulia-navy px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? tx("Enregistrement…") : tx("Enregistrer")}</button>
        </div>
      </div>
    </Modal>
  );
}
