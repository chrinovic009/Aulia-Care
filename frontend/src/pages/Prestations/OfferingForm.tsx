import { useState } from "react";
import { Check, X } from "lucide-react";
import type { OfferingDraft, OfferingNode } from "../../api/careOfferings";
import { tr, tx, txn } from "../../i18n";

export const field = "h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none transition focus:border-teal-500 focus:ring-4 focus:ring-teal-500/15 dark:border-slate-700 dark:bg-slate-950 dark:text-white";

/** Name, code, price (or "sans tarif") and description of a service. */
export default function OfferingForm({ initial, parentLabel, onSubmit, onCancel }: {
  initial?: OfferingNode | null;
  parentLabel?: string | null;
  onSubmit: (draft: OfferingDraft) => Promise<void>;
  onCancel: () => void;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [code, setCode] = useState(initial?.code ?? "");
  const [priced, setPriced] = useState(initial ? initial.price !== null : true);
  const [price, setPrice] = useState(initial?.price ? String(initial.price) : "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const priceValue = Number(price.replace(",", "."));
  const ready = name.trim().length > 0 && (!priced || (Number.isFinite(priceValue) && priceValue > 0));

  const submit = async () => {
    if (!ready) return;
    setBusy(true);
    setError(null);
    try {
      await onSubmit({ name: name.trim(), code: code.trim(), description: description.trim(), price: priced ? priceValue : null });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Enregistrement impossible.");
      setBusy(false);
    }
  };

  return (
    <form onSubmit={(event) => { event.preventDefault(); void submit(); }} className="rounded-2xl border border-teal-200 bg-teal-50/50 p-3.5 shadow-sm dark:border-teal-500/30 dark:bg-teal-500/5">
      <p className="mb-2.5 text-xs font-semibold text-teal-800 dark:text-teal-200">
        {initial ? tr("Modifier « {0} »", initial.name) : parentLabel ? tr("Nouveau sous-service de « {0} »", parentLabel) : tx("Nouveau service de l’unité")}
      </p>
      <div className="grid gap-2.5 sm:grid-cols-[minmax(0,1fr)_140px]">
        <input autoFocus value={name} onChange={(event) => setName(event.target.value)} placeholder={tx("Nom * (ex. Chirurgie viscérale et digestive)")} maxLength={120} className={field} />
        <input value={code} onChange={(event) => setCode(event.target.value)} placeholder={tx("Code (facultatif)")} maxLength={30} className={field} />
      </div>
      <div className="mt-2.5 grid gap-2.5 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-center">
        <div className="inline-flex rounded-xl border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-950">
          <button type="button" onClick={() => setPriced(true)} aria-pressed={priced} className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${priced ? "bg-aulia-navy text-white" : "text-slate-600 dark:text-slate-300"}`}>{tx("Tarifé")}</button>
          <button type="button" onClick={() => setPriced(false)} aria-pressed={!priced} className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${!priced ? "bg-aulia-navy text-white" : "text-slate-600 dark:text-slate-300"}`}>{tx("Sans tarif")}</button>
        </div>
        {priced
          ? <input value={price} onChange={(event) => setPrice(event.target.value)} inputMode="decimal" placeholder={tx("Prix en CDF *")} className={field} />
          : <p className="text-xs text-slate-500 dark:text-slate-400">{tx("Regroupement, ou service non facturé à part : ses sous-services portent les prix.")}</p>}
      </div>
      <textarea value={description} onChange={(event) => setDescription(event.target.value)} placeholder={tx("Description (facultative)")} maxLength={500} rows={2} className="mt-2.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white" />
      {error && <p className="mt-2 text-xs text-rose-600">{txn(error)}</p>}
      <div className="mt-2.5 flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:text-slate-300"><X size={14} /> {tx("Annuler")}</button>
        <button type="submit" disabled={!ready || busy} className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-50"><Check size={14} /> {busy ? tx("Enregistrement…") : tx("Enregistrer")}</button>
      </div>
    </form>
  );
}
