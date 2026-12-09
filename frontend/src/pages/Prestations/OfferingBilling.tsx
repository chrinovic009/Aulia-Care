import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, Minus, Plus, Receipt, Search, Trash2, UserRound } from "lucide-react";
import { billOfferings, fetchBillingCatalogue, money, searchBillingPatients, type BillingPatient, type BillResult, type CatalogueItem } from "../../api/careOfferings";
import { invoiceStatusLabel } from "../../api/antenatal";
import { field } from "./OfferingForm";
import { tx, txn } from "../../i18n";

type Line = { item: CatalogueItem; quantity: number };

/** Puts a unit's services on a patient's invoice, at today's prices; the cashier collects it. */
export default function OfferingBilling() {
  const [patientQuery, setPatientQuery] = useState("");
  const [patients, setPatients] = useState<BillingPatient[]>([]);
  const [patient, setPatient] = useState<BillingPatient | null>(null);
  const [query, setQuery] = useState("");
  const [catalogue, setCatalogue] = useState<CatalogueItem[]>([]);
  const [lines, setLines] = useState<Line[]>([]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<BillResult | null>(null);

  useEffect(() => {
    if (patient || patientQuery.trim().length < 2) { setPatients([]); return; }
    const timer = window.setTimeout(() => { searchBillingPatients(patientQuery).then(setPatients).catch(() => setPatients([])); }, 300);
    return () => window.clearTimeout(timer);
  }, [patientQuery, patient]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      fetchBillingCatalogue(query).then((items) => { setCatalogue(items); setError(null); }).catch((caught) => setError(caught instanceof Error ? caught.message : "Catalogue indisponible."));
    }, 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  const total = useMemo(() => lines.reduce((sum, line) => sum + line.item.price * line.quantity, 0), [lines]);
  const groups = useMemo(() => {
    const map = new Map<string, CatalogueItem[]>();
    for (const item of catalogue) map.set(item.unit.name, [...(map.get(item.unit.name) ?? []), item]);
    return [...map.entries()];
  }, [catalogue]);

  const add = (item: CatalogueItem) => setLines((current) => current.some((line) => line.item.id === item.id)
    ? current.map((line) => (line.item.id === item.id ? { ...line, quantity: Math.min(50, line.quantity + 1) } : line))
    : [...current, { item, quantity: 1 }]);
  const setQuantity = (id: string, quantity: number) => setLines((current) => current.map((line) => (line.item.id === id ? { ...line, quantity: Math.max(1, Math.min(50, quantity)) } : line)));

  const submit = async () => {
    if (!patient || !lines.length) return;
    setBusy(true);
    setError(null);
    try {
      const result = await billOfferings({ patientId: patient.id, items: lines.map((line) => ({ offeringId: line.item.id, quantity: line.quantity })), note: note.trim() || undefined });
      setDone(result);
      setLines([]);
      setNote("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Facturation impossible.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-5 2xl:grid-cols-[minmax(0,1fr)_420px]">
      <section className="aulia-card min-w-0 p-5">
        <h2 className="text-base font-semibold text-slate-900 dark:text-white">{tx("Prestations facturables")}</h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{tx("Les prix sont ceux fixés aujourd’hui par le responsable de chaque unité.")}</p>
        <label className="relative mt-4 block">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={tx("Rechercher une prestation, une unité ou un code")} className={`${field} h-11 pl-9`} />
        </label>
        <div className="mt-4 max-h-[560px] space-y-4 overflow-y-auto pr-1">
          {groups.map(([unit, items]) => (
            <div key={unit}>
              <p className="mb-1.5 text-xs font-bold uppercase tracking-[.14em] text-teal-700 dark:text-teal-300">{txn(unit)}</p>
              <ul className="space-y-1.5">
                {items.map((item) => (
                  <li key={item.id}>
                    <button type="button" onClick={() => add(item)} className="flex w-full items-center gap-3 rounded-xl border border-slate-200 px-3 py-2.5 text-left transition hover:border-teal-400 hover:bg-teal-50/40 dark:border-slate-800 dark:hover:bg-teal-500/5">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-slate-900 dark:text-white">{txn(item.name)}</span>
                        {item.path.length > 1 && <span className="block truncate text-xs text-slate-500">{txn(item.path.slice(0, -1).join(" › "))}</span>}
                      </span>
                      <span className="shrink-0 text-sm font-semibold text-emerald-700 dark:text-emerald-300">{txn(money(item.price))}</span>
                      <Plus size={16} className="shrink-0 text-teal-600" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          {!catalogue.length && <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500 dark:border-slate-700">{query ? tx("Aucune prestation trouvée.") : tx("Aucune prestation tarifée pour l’instant : les responsables d’unité créent leurs services et leurs prix.")}</p>}
        </div>
      </section>

      <aside className="aulia-card h-fit space-y-4 p-5 2xl:sticky 2xl:top-24">
        <div>
          <p className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white"><UserRound size={16} className="text-teal-600" /> {tx("Patient")}</p>
          {patient ? (
            <div className="mt-2 flex items-center justify-between gap-3 rounded-xl bg-teal-50 px-3 py-2.5 dark:bg-teal-500/10">
              <span className="min-w-0"><span className="block truncate text-sm font-semibold text-slate-900 dark:text-white">{txn(patient.name)}</span><span className="text-xs text-slate-500">{txn(patient.phone) || "—"}</span></span>
              <button type="button" onClick={() => { setPatient(null); setPatientQuery(""); setDone(null); }} className="text-xs font-semibold text-teal-700 dark:text-teal-300">{tx("Changer")}</button>
            </div>
          ) : (
            <div className="relative mt-2">
              <input value={patientQuery} onChange={(event) => setPatientQuery(event.target.value)} placeholder={tx("Nom ou téléphone du patient")} className={`${field} h-11`} />
              {patients.length > 0 && (
                <ul className="absolute z-20 mt-1 max-h-64 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white p-1 shadow-lg dark:border-slate-700 dark:bg-slate-950">
                  {patients.map((item) => <li key={item.id}><button type="button" onClick={() => { setPatient(item); setPatients([]); setDone(null); }} className="w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-slate-50 dark:hover:bg-slate-900"><span className="font-medium text-slate-900 dark:text-white">{txn(item.name)}</span> <span className="text-xs text-slate-500">{txn(item.phone) || ""}</span></button></li>)}
                </ul>
              )}
            </div>
          )}
        </div>

        <div>
          <p className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white"><Receipt size={16} className="text-teal-600" /> {tx("Facture")}</p>
          <ul className="mt-2 space-y-2">
            {lines.map((line) => (
              <li key={line.item.id} className="rounded-xl border border-slate-200 p-2.5 dark:border-slate-800">
                <div className="flex items-start justify-between gap-2">
                  <span className="min-w-0 text-sm"><span className="block truncate font-medium text-slate-900 dark:text-white">{txn(line.item.name)}</span><span className="text-xs text-slate-500">{txn(line.item.unit.name)} · {txn(money(line.item.price))}</span></span>
                  <button type="button" onClick={() => setLines((current) => current.filter((item) => item.item.id !== line.item.id))} className="rounded-lg p-1 text-rose-500 hover:bg-rose-50" aria-label={tx("Retirer")}><Trash2 size={14} /></button>
                </div>
                <div className="mt-2 flex items-center justify-between">
                  <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700">
                    <button type="button" onClick={() => setQuantity(line.item.id, line.quantity - 1)} className="p-1.5" aria-label={tx("Moins")}><Minus size={13} /></button>
                    <span className="w-8 text-center text-sm font-semibold">{txn(line.quantity)}</span>
                    <button type="button" onClick={() => setQuantity(line.item.id, line.quantity + 1)} className="p-1.5" aria-label={tx("Plus")}><Plus size={13} /></button>
                  </div>
                  <span className="text-sm font-semibold text-slate-900 dark:text-white">{txn(money(line.item.price * line.quantity))}</span>
                </div>
              </li>
            ))}
            {!lines.length && <li className="rounded-xl bg-slate-50 px-3 py-4 text-center text-xs text-slate-500 dark:bg-slate-900">{tx("Choisissez les prestations réalisées dans la liste.")}</li>}
          </ul>
          <input value={note} onChange={(event) => setNote(event.target.value)} maxLength={300} placeholder={tx("Note pour la caisse (facultative)")} className={`${field} mt-3`} />
          <div className="mt-3 flex items-center justify-between border-t border-slate-200 pt-3 dark:border-slate-800">
            <span className="text-sm text-slate-500">{tx("Total")}</span>
            <span className="text-lg font-bold text-slate-900 dark:text-white">{txn(money(total))}</span>
          </div>
          {error && <p className="mt-2 text-sm text-rose-600">{txn(error)}</p>}
          <button type="button" onClick={() => void submit()} disabled={!patient || !lines.length || busy} className="mt-3 w-full rounded-xl bg-aulia-navy px-4 py-3 text-sm font-semibold text-white disabled:opacity-50">{busy ? tx("Envoi…") : tx("Envoyer la facture à la caisse")}</button>
          {done && (
            <p className="mt-3 flex items-start gap-2 rounded-xl bg-emerald-50 px-3 py-2.5 text-sm text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-200">
              <CheckCircle2 size={16} className="mt-0.5 shrink-0" /> {tx("Facture de")} {txn(money(done.total))} {tx("créée :")} {txn(invoiceStatusLabel(done.status))}.
            </p>
          )}
        </div>
      </aside>
    </div>
  );
}
