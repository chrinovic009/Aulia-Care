import { useState } from "react";
import { Pause, Pencil, Play, Plus, RefreshCw, Trash2 } from "lucide-react";
import { tr, tx } from "../../../i18n";
import { Badge, buttonClass, ClinicSelect, day, Feedback, ghostClass, inputClass, money, Panel, State, Table, useAction, useClinics, useConsole } from "./shared";

type Plan = { id: string; code: string; kind: string; name: string; description: string | null; price: string | number; currency: string; periodMonths: number; trialDays: number; graceDays: number; layers: string[]; modules: string[]; active: boolean; _count: { licences: number }; addonLicenceCount: number };
type Licence = { id: string; clinic: { name: string; status: string }; plan: Plan; effectiveStatus: string; startsAt: string; endsAt: string; daysLeft: number; autoRenew: boolean; addons: string[]; suspendedReason: string | null; layersOutsideLicence: string[] };
type Rule = { licenceId: string; clinicName: string; plan: string; graceDays: number; suspensionDue: boolean; daysLate: number; unpaid: number; daysLeft: number; expiringSoon: boolean };
type Catalog = { modules: Array<{ key: string; label: string }> };
const LAYERS: Record<string, string> = { CORE: "Core", DIAGNOSTIC: "Diagnostic Agent", CONNECTED: "Connected Care" };
const emptyPlan = { code: "", kind: "PLAN", name: "", description: "", price: "", currency: "USD", periodMonths: "12", trialDays: "30", graceDays: "15", layers: ["CORE"], modules: [] as string[] };

/** Onglet 5 — offres, licences (droits d'usage), essais, renouvellements et règles de suspension. */
export default function Abonnements() {
  const plans = useConsole<Plan[]>("/platform/console/plans");
  const licences = useConsole<Licence[]>("/platform/console/licences");
  const rules = useConsole<Rule[]>("/platform/console/billing-rules");
  const catalog = useConsole<Catalog>("/platform/modules/catalog");
  const clinics = useClinics();
  const reloadAll = async () => { await Promise.all([plans.reload(), licences.reload(), rules.reload()]); };
  const { busy, message, run } = useAction(reloadAll);
  const [plan, setPlan] = useState(emptyPlan);
  const [editingPlanId, setEditingPlanId] = useState<string | null>(null);
  const [assign, setAssign] = useState({ clinicId: "", planId: "", trial: false, autoRenew: true, addons: [] as string[] });
  const offers = (plans.data ?? []).filter((row) => row.kind === "PLAN" && row.active);
  const addons = (plans.data ?? []).filter((row) => row.kind === "ADDON" && row.active);
  const toggle = (list: string[], value: string) => (list.includes(value) ? list.filter((item) => item !== value) : [...list, value]);
  const setStatus = (licence: Licence, status: string) => {
    const reason = status === "ACTIVE" ? "Rétablie" : window.prompt(tx("Motif contractuel (conservé dans le journal) :"));
    if (reason) void run(`/platform/console/licences/${licence.id}/status`, "PATCH", { status, reason }, tx("Licence mise à jour."));
  };
  const editPlan = (row: Plan) => {
    setEditingPlanId(row.id);
    setPlan({ code: row.code, kind: row.kind, name: row.name, description: row.description ?? "", price: String(row.price), currency: row.currency, periodMonths: String(row.periodMonths), trialDays: String(row.trialDays), graceDays: String(row.graceDays), layers: row.layers, modules: row.modules });
  };
  const clearPlanForm = () => { setEditingPlanId(null); setPlan(emptyPlan); };

  return (
    <div className="space-y-6">
      <Feedback message={message} />
      <Panel title="Règles contractuelles à appliquer" action={<button type="button" className={ghostClass} onClick={() => void rules.reload()}><RefreshCw className="h-3 w-3" />{tx("Recalculer")}</button>}>
        <p className="mb-3 text-sm text-gray-500 dark:text-gray-400">{tx("La règle propose ; vous décidez. Suspendre une licence n’interrompt pas les soins : couper l’accès au logiciel reste une action séparée de l’onglet Établissements.")}</p>
        {!rules.data ? <State loading={rules.loading} error={rules.error} onRetry={rules.reload} /> : (
          <Table head={["Établissement", "Offre", "Impayé", "Retard", "Échéance", "Proposition"]} empty="Aucune licence à traiter." rows={rules.data.map((row) => [row.clinicName, row.plan, row.unpaid ? money(row.unpaid) : "—", row.daysLate > 0 ? tr("{0} j (délai {1} j)", row.daysLate, row.graceDays) : "—", tr("{0} j", row.daysLeft), row.suspensionDue ? <Badge key="s" status="CRITICAL" label={tx("Suspension possible")} /> : row.expiringSoon ? <Badge key="e" status="MEDIUM" label={tx("Renouvellement à préparer")} /> : <Badge key="r" status="PENDING" label={tx("Relance")} />])} />
        )}
      </Panel>
      <Panel title="Attribuer une licence">
        <div className="grid gap-3 md:grid-cols-3">
          <ClinicSelect value={assign.clinicId} onChange={(id) => setAssign({ ...assign, clinicId: id })} clinics={clinics.data ?? []} />
          <select className={inputClass} value={assign.planId} onChange={(event) => setAssign({ ...assign, planId: event.target.value })}>
            <option value="">{tx("Choisir une offre")}</option>
            {offers.map((row) => <option key={row.id} value={row.id}>{row.name} — {money(Number(row.price), row.currency)} / {row.periodMonths} {tx("mois")}</option>)}
          </select>
          <div className="flex flex-wrap items-center gap-3 text-sm text-gray-700 dark:text-gray-300">
            <label className="flex items-center gap-2"><input type="checkbox" checked={assign.trial} onChange={(event) => setAssign({ ...assign, trial: event.target.checked })} />{tx("Période d’essai")}</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={assign.autoRenew} onChange={(event) => setAssign({ ...assign, autoRenew: event.target.checked })} />{tx("Renouvellement automatique")}</label>
          </div>
        </div>
        {addons.length ? <div className="mt-3 flex flex-wrap gap-3 text-sm text-gray-700 dark:text-gray-300">{addons.map((row) => <label key={row.id} className="flex items-center gap-2"><input type="checkbox" checked={assign.addons.includes(row.code)} onChange={() => setAssign({ ...assign, addons: toggle(assign.addons, row.code) })} />{row.name} (+{money(Number(row.price), row.currency)})</label>)}</div> : null}
        <button type="button" className={`${buttonClass} mt-3`} disabled={busy || !assign.clinicId || !assign.planId} onClick={() => run("/platform/console/licences", "POST", assign, tx("Licence attribuée (facture émise hors essai)."))}>{tx("Attribuer")}</button>
      </Panel>
      <Panel title="Licences">
        {!licences.data ? <State loading={licences.loading} error={licences.error} onRetry={licences.reload} /> : (
          <Table head={["Établissement", "Offre et droits", "Période", "État", "Actions"]} empty="Aucune licence." rows={licences.data.map((row) => [
            row.clinic.name,
            <span key="p">{row.plan.name}{row.addons.length ? ` + ${row.addons.join(", ")}` : ""}<br /><span className="text-xs text-gray-500">{row.plan.layers.map((layer) => LAYERS[layer] ?? layer).join(" + ")}{row.layersOutsideLicence.length ? ` · ${tx("hors licence :")} ${row.layersOutsideLicence.join(", ")}` : ""}</span></span>,
            <span key="d">{day(row.startsAt)} → {day(row.endsAt)}<br /><span className="text-xs text-gray-500">{row.daysLeft >= 0 ? tr("{0} j restants", row.daysLeft) : tx("échue")}{row.autoRenew ? ` · ${tx("auto")}` : ""}</span></span>,
            <span key="s"><Badge status={row.effectiveStatus} />{row.suspendedReason ? <><br /><span className="text-xs text-gray-500">{row.suspendedReason}</span></> : null}</span>,
            row.effectiveStatus === "CANCELLED" ? "—" : <div key="a" className="flex flex-wrap gap-1">
              <button type="button" className={ghostClass} disabled={busy} onClick={() => run(`/platform/console/licences/${row.id}/renew`, "POST", undefined, tx("Licence renouvelée, facture émise."))}>{tx("Renouveler")}</button>
              {row.effectiveStatus === "SUSPENDED" ? <button type="button" className={ghostClass} disabled={busy} onClick={() => setStatus(row, "ACTIVE")}>{tx("Rétablir")}</button> : <button type="button" className={ghostClass} disabled={busy} onClick={() => setStatus(row, "SUSPENDED")}>{tx("Suspendre")}</button>}
              <button type="button" className={ghostClass} disabled={busy} onClick={() => setStatus(row, "CANCELLED")}>{tx("Résilier")}</button>
            </div>,
          ])} />
        )}
      </Panel>
      <Panel title="Offres et options">
        {!plans.data ? <State loading={plans.loading} error={plans.error} onRetry={plans.reload} /> : (
          <Table head={["Offre", "Type", "Prix", "Essai / délai de grâce", "Fonctionnalités", "Licences liées", "Actions"]} empty="Aucune offre définie." rows={plans.data.map((row) => { const linkedLicences = row._count.licences + row.addonLicenceCount; return [<span key="n">{row.name}<br /><span className="text-xs text-gray-500">{row.code}{row.active ? "" : ` · ${tx("Suspendue")}`}</span></span>, row.kind === "ADDON" ? tx("Option") : tx("Offre"), `${money(Number(row.price), row.currency)} / ${row.periodMonths} ${tx("mois")}`, tr("{0} j / {1} j", row.trialDays, row.graceDays), <span key="f" className="text-xs">{row.layers.map((layer) => LAYERS[layer] ?? layer).join(" + ") || "—"}{row.modules.length ? ` · ${tr("{0} modules", row.modules.length)}` : ""}</span>, linkedLicences, <div key="actions" className="flex flex-wrap gap-1"><button type="button" className={ghostClass} disabled={busy} onClick={() => editPlan(row)}><Pencil className="h-3 w-3" />{tx("Modifier")}</button><button type="button" className={ghostClass} disabled={busy} onClick={() => void run(`/platform/console/plans/${row.id}`, "PATCH", { ...row, active: !row.active }, row.active ? tx("Offre suspendue.") : tx("Offre réactivée."))}>{row.active ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}{row.active ? tx("Suspendre") : tx("Réactiver")}</button><button type="button" className={ghostClass} disabled={busy || linkedLicences > 0} title={linkedLicences > 0 ? tx("Suppression impossible : offre liée à une licence.") : undefined} onClick={() => { if (window.confirm(tr("Supprimer définitivement « {0} » ? Cette action est irréversible.", row.name))) void run(`/platform/console/plans/${row.id}`, "DELETE", undefined, tx("Offre supprimée.")); }}><Trash2 className="h-3 w-3" />{tx("Supprimer")}</button></div>]; })} />
        )}
        <div className="mt-5 border-t border-gray-200 pt-4 dark:border-gray-800">
          <h4 className="mb-3 text-sm font-semibold text-gray-700 dark:text-gray-300">{tx(editingPlanId ? "Modifier l’offre ou l’option" : "Nouvelle offre ou option")}</h4>
          <div className="grid gap-3 md:grid-cols-4">
            <input className={inputClass} placeholder={tx("Code (ex. CORE_STANDARD)")} value={plan.code} disabled={!!editingPlanId} onChange={(event) => setPlan({ ...plan, code: event.target.value })} />
            <input className={inputClass} placeholder={tx("Nom")} value={plan.name} onChange={(event) => setPlan({ ...plan, name: event.target.value })} />
            <select className={inputClass} value={plan.kind} onChange={(event) => setPlan({ ...plan, kind: event.target.value })}><option value="PLAN">{tx("Offre")}</option><option value="ADDON">{tx("Option complémentaire")}</option></select>
            <div className="flex gap-2"><input className={inputClass} placeholder={tx("Prix")} inputMode="decimal" value={plan.price} onChange={(event) => setPlan({ ...plan, price: event.target.value })} /><input className={`${inputClass} w-20`} value={plan.currency} onChange={(event) => setPlan({ ...plan, currency: event.target.value })} /></div>
            <label className="text-xs text-gray-500">{tx("Durée (mois)")}<input className={inputClass} value={plan.periodMonths} onChange={(event) => setPlan({ ...plan, periodMonths: event.target.value })} /></label>
            <label className="text-xs text-gray-500">{tx("Essai (jours)")}<input className={inputClass} value={plan.trialDays} onChange={(event) => setPlan({ ...plan, trialDays: event.target.value })} /></label>
            <label className="text-xs text-gray-500">{tx("Délai de grâce avant suspension (jours)")}<input className={inputClass} value={plan.graceDays} onChange={(event) => setPlan({ ...plan, graceDays: event.target.value })} /></label>
            <div className="flex flex-wrap items-end gap-3 text-sm text-gray-700 dark:text-gray-300">{Object.entries(LAYERS).map(([key, label]) => <label key={key} className="flex items-center gap-2"><input type="checkbox" checked={plan.layers.includes(key)} onChange={() => setPlan({ ...plan, layers: toggle(plan.layers, key) })} />{label}</label>)}</div>
          </div>
          <textarea className={`${inputClass} mt-3 min-h-20 py-2`} placeholder={tx("Description (facultative)")} value={plan.description} onChange={(event) => setPlan({ ...plan, description: event.target.value })} />
          <details className="mt-3 text-sm text-gray-700 dark:text-gray-300">
            <summary className="cursor-pointer">{tr("Modules inclus ({0}) — vide : selon la taille de l’établissement", plan.modules.length)}</summary>
            <div className="mt-2 grid gap-2 md:grid-cols-3">{(catalog.data?.modules ?? []).map((module) => <label key={module.key} className="flex items-center gap-2"><input type="checkbox" checked={plan.modules.includes(module.key)} onChange={() => setPlan({ ...plan, modules: toggle(plan.modules, module.key) })} />{tx(module.label)}</label>)}</div>
          </details>
          <div className="mt-3 flex flex-wrap gap-2"><button type="button" className={buttonClass} disabled={busy || !plan.code || !plan.name || !plan.price} onClick={async () => { const saved = await run(editingPlanId ? `/platform/console/plans/${editingPlanId}` : "/platform/console/plans", editingPlanId ? "PATCH" : "POST", plan, editingPlanId ? tx("Offre modifiée.") : tx("Offre enregistrée.")); if (saved) clearPlanForm(); }}><Plus className="h-4 w-4" />{tx(editingPlanId ? "Enregistrer les modifications" : "Enregistrer l’offre")}</button>{editingPlanId ? <button type="button" className={ghostClass} onClick={clearPlanForm}>{tx("Annuler")}</button> : null}</div>
        </div>
      </Panel>
    </div>
  );
}
