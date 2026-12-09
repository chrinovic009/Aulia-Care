import { useCallback, useEffect, useMemo, useState } from "react";
import { Layers3, Receipt, Search, UserCog } from "lucide-react";
import PageMeta from "../../components/common/PageMeta";
import { fetchOfferingUnits, type OfferingUnits } from "../../api/careOfferings";
import OfferingBilling from "./OfferingBilling";
import OfferingTreeEditor from "./OfferingTreeEditor";
import UnitResponsablesModal from "./UnitResponsablesModal";
import { field } from "./OfferingForm";
import { tx, txn } from "../../i18n";

type Tab = "catalogue" | "billing";

/**
 * Prestations & tarifs: each unit's responsable builds its services and
 * sub-services with their prices (as in a real hospital: Chirurgie générale ›
 * Chirurgie viscérale et digestive › Appendicectomie); physicians, reception
 * and cashier bill them.
 */
export default function PrestationsTarifs() {
  const [data, setData] = useState<OfferingUnits | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("catalogue");
  const [unitId, setUnitId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [naming, setNaming] = useState<OfferingUnits["units"][number] | null>(null);

  const load = useCallback(async () => {
    try {
      const result = await fetchOfferingUnits();
      setData(result);
      setUnitId((current) => current ?? result.units[0]?.id ?? null);
      if (!result.units.length && result.canBill) setTab("billing");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Prestations indisponibles.");
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const units = useMemo(() => {
    const term = query.trim().toLowerCase();
    return (data?.units ?? []).filter((unit) => !term || `${unit.name} ${unit.department.name}`.toLowerCase().includes(term));
  }, [data, query]);
  const selected = data?.units.find((unit) => unit.id === unitId) ?? null;
  const hasCatalogueTab = Boolean(data && (data.isManager || data.units.length));

  return (
    <div className="mx-auto max-w-[1500px] space-y-5">
      <PageMeta title={tx("Prestations & tarifs | Aulia Care")} description={tx("Services, sous-services et prix de chaque unité, et leur facturation.")} />
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-aulia-navy via-[#0d3550] to-aulia-teal p-6 text-white shadow-lg sm:p-8">
        <div className="absolute -right-16 -top-16 h-56 w-56 rounded-full bg-white/10 blur-2xl" aria-hidden />
        <p className="text-xs font-bold uppercase tracking-[.2em] text-teal-100">{tx("Prestations & tarifs")}</p>
        <h1 className="mt-2 text-2xl font-semibold sm:text-3xl">{tx("Chaque unité, ses services, ses prix")}</h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-white/80">{tx("Le responsable d’une unité organise ses services comme à l’hôpital — service, sous-service, acte — et fixe le prix de chacun. Un service peut rester sans tarif. Chaque prix est historisé et facturé tel qu’il est le jour même.")}</p>
        <div className="mt-5 inline-flex rounded-2xl bg-white/10 p-1 backdrop-blur">
          {hasCatalogueTab && <button type="button" onClick={() => setTab("catalogue")} className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${tab === "catalogue" ? "bg-white text-aulia-navy" : "text-white/85 hover:bg-white/10"}`}><Layers3 size={16} /> {tx("Services des unités")}</button>}
          {data?.canBill && <button type="button" onClick={() => setTab("billing")} className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${tab === "billing" ? "bg-white text-aulia-navy" : "text-white/85 hover:bg-white/10"}`}><Receipt size={16} /> {tx("Facturer")}</button>}
        </div>
      </section>

      {error && <p className="rounded-2xl bg-rose-50 p-4 text-sm text-rose-700 dark:bg-rose-500/10 dark:text-rose-200">{txn(error)}</p>}
      {!data && !error && <p className="p-6 text-sm text-slate-500">{tx("Chargement…")}</p>}

      {data && tab === "catalogue" && hasCatalogueTab && (
        <div className="grid gap-5 xl:grid-cols-[340px_minmax(0,1fr)]">
          <aside className="aulia-card h-fit p-4">
            <label className="relative block">
              <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={tx("Unité ou département")} className={`${field} pl-9`} />
            </label>
            <ul className="mt-3 max-h-[620px] space-y-1.5 overflow-y-auto pr-1">
              {units.map((unit) => (
                <li key={unit.id}>
                  <button type="button" onClick={() => setUnitId(unit.id)} className={`w-full rounded-2xl border px-3 py-2.5 text-left transition ${unit.id === unitId ? "border-teal-400 bg-teal-50/70 ring-2 ring-teal-500/15 dark:bg-teal-500/10" : "border-slate-200 hover:border-slate-300 dark:border-slate-800"}`}>
                    <span className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">{txn(unit.department.name)}</span>
                    <span className="flex items-center justify-between gap-2"><span className="truncate text-sm font-semibold text-slate-900 dark:text-white">{txn(unit.name)}</span><span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">{txn(unit.offerings)}</span></span>
                    <span className="mt-0.5 block truncate text-xs text-slate-500">{unit.responsables.length ? txn(unit.responsables.map((person) => person.name).join(", ")) : tx("Aucun responsable nommé")}</span>
                  </button>
                </li>
              ))}
              {!units.length && <li className="p-4 text-center text-sm text-slate-500">{data.units.length ? tx("Aucune unité trouvée.") : tx("Aucune unité configurée.")}</li>}
            </ul>
          </aside>
          <section className="aulia-card min-w-0 p-5">
            {selected ? (
              <>
                <div className="mb-4 flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-teal-700 dark:text-teal-300">{txn(selected.department.name)}</p>
                    <h2 className="text-xl font-semibold text-slate-900 dark:text-white">{txn(selected.name)}</h2>
                    <p className="mt-1 text-sm text-slate-500">{tx("Responsable :")} {selected.responsables.length ? txn(selected.responsables.map((person) => person.name).join(", ")) : tx("à nommer")}</p>
                  </div>
                  {data.isManager && <button type="button" onClick={() => setNaming(selected)} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"><UserCog size={16} /> {tx("Nommer le responsable")}</button>}
                </div>
                <OfferingTreeEditor unitId={selected.id} onChanged={() => void load()} />
              </>
            ) : <p className="p-6 text-sm text-slate-500">{tx("Choisissez une unité.")}</p>}
          </section>
        </div>
      )}

      {data && tab === "billing" && data.canBill && <OfferingBilling />}
      {data && !hasCatalogueTab && !data.canBill && <p className="aulia-card p-6 text-sm text-slate-500">{tx("Vous n’êtes responsable d’aucune unité. L’administration nomme le responsable de chaque unité.")}</p>}
      <UnitResponsablesModal unit={txn(naming)} onClose={() => setNaming(null)} onSaved={() => void load()} />
    </div>
  );
}
