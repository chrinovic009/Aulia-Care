import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, Check, LoaderCircle, Save, SlidersHorizontal } from "lucide-react";
import { ApiError, apiFetch } from "../../config/api";
import { tr, tx, txn } from "../../i18n";

type Module = { key: string; label: string; description: string; group: string; requires: string[]; requiresAny: string[]; unitKinds: string[] };
type Preset = { key: string; label: string; description: string; modules: string[] };
type Clinic = { id: string; name: string; brandDisplayName?: string | null; establishmentType: string; city?: string | null };
type ClinicModules = { clinic: Clinic; configured: boolean; preset: string | null; enabledModules: string[]; unitsByKind: Record<string, number> };

const GROUPS = ["Soins", "Plateau technique", "Médicament", "Gestion", "Pilotage et qualité"];
const ESSENTIALS = "Patients et dossier, accueil, consultations, prescriptions, rendez-vous, facturation et caisse, personnel, administration, messagerie interne et journal d’audit.";
const errorText = (error: unknown) => (error instanceof ApiError && typeof error.body?.message === "string" ? error.body.message : error instanceof Error ? error.message : "Action impossible.");

/**
 * Espace DEV : ajuster Aulia Care à la taille de chaque établissement.
 * Un préréglage de taille coche les modules usuels, puis chaque module se règle
 * à la main ; les dépendances sont tenues automatiquement. Désactiver un module
 * le masque et le ferme côté serveur, sans supprimer aucune donnée.
 */
export default function ModulesEtablissement() {
  const [catalog, setCatalog] = useState<{ modules: Module[]; presets: Preset[] } | null>(null);
  const [clinics, setClinics] = useState<Clinic[]>([]);
  const [clinicId, setClinicId] = useState<string>(() => { try { return window.sessionStorage.getItem("aulia.provisioning.clinic-id") ?? ""; } catch { return ""; } });
  const [current, setCurrent] = useState<ClinicModules | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [preset, setPreset] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string; warnings?: string[] } | null>(null);

  useEffect(() => {
    void Promise.all([apiFetch<{ modules: Module[]; presets: Preset[] }>("/platform/modules/catalog"), apiFetch<Clinic[]>("/platform/provisioning/clinics")])
      .then(([c, list]) => { setCatalog(c); setClinics(list); setClinicId((id) => (id && list.some((clinic) => clinic.id === id) ? id : list[0]?.id ?? "")); })
      .catch((error) => setMessage({ kind: "error", text: errorText(error) }));
  }, []);
  const load = useCallback(async (id: string) => {
    if (!id) return;
    try { const data = await apiFetch<ClinicModules>(`/platform/modules/clinics/${id}`); setCurrent(data); setSelected(data.enabledModules); setPreset(data.preset); setMessage(null); } catch (error) { setMessage({ kind: "error", text: errorText(error) }); }
  }, []);
  useEffect(() => { void load(clinicId); }, [clinicId, load]);

  const byKey = useMemo(() => new Map((catalog?.modules ?? []).map((module) => [module.key, module])), [catalog]);
  const label = (key: string) => txn(byKey.get(key)?.label ?? key);
  // Enabling a module enables what it needs; disabling one disables what depends on it.
  const toggle = (key: string) => {
    setPreset(null);
    setSelected((list) => {
      if (list.includes(key)) {
        let next = list.filter((item) => item !== key);
        let changed = true;
        while (changed) {
          changed = false;
          for (const item of next) {
            const module = byKey.get(item);
            const broken = (module?.requires ?? []).some((dep) => !next.includes(dep)) || (!!module?.requiresAny.length && !module.requiresAny.some((dep) => next.includes(dep)));
            if (broken) { next = next.filter((other) => other !== item); changed = true; }
          }
        }
        return next;
      }
      const module = byKey.get(key);
      const add = [key, ...(module?.requires ?? []), ...(module?.requiresAny.length && !module.requiresAny.some((dep) => list.includes(dep)) ? [module.requiresAny[0]] : [])];
      return [...new Set([...list, ...add])];
    });
  };
  const applyPreset = (item: Preset) => { setPreset(item.key); setSelected(item.modules); };
  const dirty = current ? current.preset !== preset || current.enabledModules.join() !== [...selected].sort((a, b) => (catalog?.modules.findIndex((m) => m.key === a) ?? 0) - (catalog?.modules.findIndex((m) => m.key === b) ?? 0)).join() || !current.configured : false;
  const disabledWithUnits = current ? Object.entries(current.unitsByKind).filter(([kind]) => (catalog?.modules ?? []).some((m) => m.unitKinds.includes(kind) && !selected.includes(m.key))) : [];
  const save = async () => {
    setSaving(true);
    try {
      const result = await apiFetch<ClinicModules & { warnings: string[] }>(`/platform/modules/clinics/${clinicId}`, { method: "PUT", body: JSON.stringify({ preset, modules: selected }) });
      setMessage({ kind: "ok", text: tx("Modules enregistrés. Les équipes les verront à leur prochaine navigation ; aucune donnée n’a été supprimée."), warnings: result.warnings });
      await load(clinicId);
    } catch (error) { setMessage({ kind: "error", text: errorText(error) }); } finally { setSaving(false); }
  };

  if (!catalog) return <main className="grid min-h-[60vh] place-items-center text-sm text-slate-500"><LoaderCircle className="h-5 w-5 animate-spin" /></main>;
  return (
    <main className="mx-auto w-full max-w-7xl space-y-5 px-4 py-6 sm:px-6 lg:px-8">
      <section className="rounded-[2rem] border border-aulia-teal/30 bg-gradient-to-br from-aulia-navy via-slate-950 to-aulia-teal p-6 text-white sm:p-8">
        <p className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-bold tracking-[.14em]"><SlidersHorizontal className="h-4 w-4" />{tx("TAILLE ET MODULES")}</p>
        <h1 className="mt-3 text-2xl font-bold sm:text-3xl">{tx("Ajuster Aulia Care à chaque établissement")}</h1>
        <p className="mt-2 max-w-3xl text-sm text-slate-200">{tx("Choisissez la taille de l’établissement, puis affinez module par module. Chaque équipe ne voit que ce dont elle a besoin ; un module désactivé est masqué et fermé côté serveur, ses données sont conservées.")}</p>
        <select value={clinicId} onChange={(event) => { setClinicId(event.target.value); try { window.sessionStorage.setItem("aulia.provisioning.clinic-id", event.target.value); } catch { /* préférence locale */ } }} className="mt-4 w-full max-w-md rounded-xl border border-white/20 bg-white/10 px-3 py-2.5 text-sm font-semibold text-white">
          {clinics.map((clinic) => <option key={clinic.id} value={clinic.id} className="text-slate-900">{txn(clinic.brandDisplayName) || txn(clinic.name)}{clinic.city ? ` · ${clinic.city}` : ""}</option>)}
        </select>
      </section>

      {message && <div className={`rounded-xl p-3 text-sm ${message.kind === "ok" ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"}`}>{txn(message.text)}{message.warnings?.map((warning) => <p key={warning} className="mt-1 text-amber-800">{txn(warning)}</p>)}</div>}

      {current && (
        <>
          <section>
            <h2 className="mb-2 text-sm font-bold uppercase tracking-wide text-aulia-teal">{tx("1. Taille de l’établissement")}</h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              {catalog.presets.map((item) => (
                <button key={item.key} type="button" onClick={() => applyPreset(item)} className={`rounded-2xl border p-4 text-left ${preset === item.key ? "border-aulia-teal bg-aulia-teal/10 ring-2 ring-aulia-teal/20" : "border-slate-200 bg-white hover:border-aulia-teal/60 dark:border-slate-800 dark:bg-slate-900"}`}>
                  <p className="font-bold text-aulia-navy dark:text-white">{txn(item.label)}</p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-300">{txn(item.description)}</p>
                  <p className="mt-2 text-xs font-semibold text-aulia-teal">{tr("{0} modules", item.modules.length)}</p>
                </button>
              ))}
            </div>
            {!current.configured && <p className="mt-2 text-xs text-amber-700">{tx("Établissement pas encore réglé : il dispose aujourd’hui de tous les modules.")}</p>}
          </section>

          <section>
            <h2 className="mb-2 text-sm font-bold uppercase tracking-wide text-aulia-teal">{tx("2. Modules")}</h2>
            <p className="mb-3 rounded-xl bg-slate-50 p-3 text-xs text-slate-600 dark:bg-slate-900 dark:text-slate-300"><b>{tx("Toujours inclus :")}</b> {tx(ESSENTIALS)}</p>
            <div className="grid gap-4 lg:grid-cols-2">
              {GROUPS.map((group) => (
                <div key={group} className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                  <h3 className="mb-2 font-bold text-aulia-navy dark:text-white">{txn(group)}</h3>
                  {catalog.modules.filter((module) => module.group === group).map((module) => {
                    const on = selected.includes(module.key);
                    const needs = [...module.requires, ...(module.requiresAny.length ? [module.requiresAny.map(label).join(tx(" ou "))] : [])];
                    return (
                      <label key={module.key} className="flex cursor-pointer items-start gap-3 border-t border-slate-100 py-2.5 first-of-type:border-0 dark:border-slate-800">
                        <input type="checkbox" checked={on} onChange={() => toggle(module.key)} className="mt-1 h-4 w-4 accent-aulia-teal" />
                        <span className="min-w-0">
                          <span className="font-semibold text-slate-800 dark:text-slate-100">{txn(module.label)}</span>
                          <span className="block text-xs text-slate-500 dark:text-slate-400">{txn(module.description)}</span>
                          {needs.length > 0 && <span className="block text-[11px] text-slate-400">{tx("Nécessite :")} {module.requires.map(label).concat(module.requiresAny.length ? [module.requiresAny.map(label).join(tx(" ou "))] : []).join(", ")}</span>}
                        </span>
                      </label>
                    );
                  })}
                </div>
              ))}
            </div>
          </section>

          {disabledWithUnits.length > 0 && <p className="flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-800"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{tr("{0} unité(s) de soins existante(s) seront masquées aux équipes ; leurs données restent en base.", disabledWithUnits.reduce((sum, [, count]) => sum + count, 0))}</p>}

          <div className="sticky bottom-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white/95 p-4 shadow-lg backdrop-blur dark:border-slate-800 dark:bg-slate-900/95">
            <p className="text-sm text-slate-600 dark:text-slate-300">{tr("{0} module(s) sur {1}", selected.length, catalog.modules.length)}{preset ? ` · ${txn(catalog.presets.find((p) => p.key === preset)?.label ?? "")}` : ` · ${tx("réglage personnalisé")}`}</p>
            <button type="button" disabled={saving || !dirty} onClick={() => void save()} className="inline-flex items-center gap-2 rounded-xl bg-aulia-teal px-5 py-2.5 text-sm font-bold text-white disabled:opacity-50">{saving ? <LoaderCircle className="h-4 w-4 animate-spin" /> : dirty ? <Save className="h-4 w-4" /> : <Check className="h-4 w-4" />}{dirty ? tx("Enregistrer") : tx("À jour")}</button>
          </div>
        </>
      )}
    </main>
  );
}
