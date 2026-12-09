import { useEffect, useMemo, useState } from "react";
import DictationButton from "../../../components/form/DictationButton";
import PatientSummaryPanel from "../../../components/patient/PatientSummaryPanel";
import { finishWorkflow, startWorkflow } from "../../../config/workflowTimer";
import { AlertTriangle, Check, CheckCircle2, Loader2, Search, UserRound, X } from "lucide-react";
import {
  computeAlert,
  computePreview,
  fetchNursingPatients,
  fetchNursingTeam,
  recordNursingAct,
  type EarlyWarningOutcome,
  type ActDefinition,
  type ActField,
  type ActValue,
  type NursingActView,
  type NursingPatient,
  type NursingServiceCode,
  type TeamMember,
} from "../../../api/nursing";
import { type FamilyTheme, iconFor, initials } from "./nursingTheme";
import { appLocale, tr, tx, txn } from "../../../i18n";

type Props = {
  service: NursingServiceCode;
  act: ActDefinition;
  theme: FamilyTheme;
  presetPatient?: NursingPatient | null;
  /** For a head nurse: only the nurses of the service he or she leads can be evaluated. */
  staffService?: NursingServiceCode | null;
  onSaved?: (act: NursingActView) => void;
  /** A dedicated pathway (e.g. the CPN visit): the patient is fixed and the pathway records the act. */
  fixedPatient?: boolean;
  onSubmit?: (values: Record<string, ActValue>) => Promise<SaveOutcome>;
  submitLabel?: string;
};

export type SaveOutcome = { alert: boolean; alertReasons: string[]; title?: string; earlyWarning?: EarlyWarningOutcome | null };

const inputClass =
  "w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-slate-400 focus:ring-4 focus:ring-slate-200/60 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:ring-slate-700/50";

const isEmpty = (value: ActValue | undefined) => value === undefined || value === "" || (Array.isArray(value) && value.length === 0);

/** Alert shown live under a field, with the same rule as the server. */
function fieldAlert(field: ActField, value: ActValue | undefined): string | null {
  if (isEmpty(value)) return null;
  if (field.type === "number") {
    const number = Number(String(value).replace(",", "."));
    if (!Number.isFinite(number)) return null;
    if (number < field.min || number > field.max) return `Entre ${field.min} et ${field.max}${field.unit ? ` ${field.unit}` : ""}`;
    if (field.alertBelow !== undefined && number < field.alertBelow) return "Valeur basse : à signaler";
    if (field.alertAbove !== undefined && number > field.alertAbove) return "Valeur élevée : à signaler";
  }
  if (field.type === "select" && field.options.find((option) => option.value === value)?.alert) return "Situation à signaler";
  if (field.type === "boolean" && field.alertWhen !== undefined && value === field.alertWhen) return "À signaler";
  return null;
}

function PatientPicker({ value, onChange }: { value: NursingPatient | null; onChange: (patient: NursingPatient | null) => void }) {
  const [search, setSearch] = useState("");
  const [patients, setPatients] = useState<NursingPatient[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (value) return;
    let alive = true;
    setLoading(true);
    const timer = window.setTimeout(() => {
      fetchNursingPatients(search)
        .then((rows) => { if (alive) setPatients(rows); })
        .catch(() => { if (alive) setPatients([]); })
        .finally(() => { if (alive) setLoading(false); });
    }, search ? 300 : 0);
    return () => { alive = false; window.clearTimeout(timer); };
  }, [search, value]);

  if (value) {
    return (
      <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50/80 p-3 dark:border-slate-700 dark:bg-slate-900">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white text-sm font-semibold text-slate-700 shadow-sm dark:bg-slate-800 dark:text-slate-100">{txn(initials(value.name))}</span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold text-slate-900 dark:text-white">{txn(value.name)}</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {txn([value.age !== null ? `${value.age} ans` : null, value.gender, value.bed ? `Lit ${value.bed}` : value.hospitalized ? "Hospitalisé" : null].filter(Boolean).join(" · "))}
          </p>
        </div>
        <button type="button" onClick={() => onChange(null)} className="rounded-xl p-2 text-slate-500 transition hover:bg-white hover:text-slate-800 dark:hover:bg-slate-800" aria-label={tx("Changer de patient")}>
          <X size={16} />
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <label className="relative block">
        <Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
        <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={tx("Rechercher un patient par son nom…")} className={`${inputClass} pl-10`} />
      </label>
      <div className="max-h-60 space-y-1.5 overflow-y-auto rounded-2xl border border-slate-100 bg-slate-50/60 p-1.5 dark:border-slate-800 dark:bg-slate-900/60">
        {loading && <p className="flex items-center gap-2 px-3 py-3 text-sm text-slate-500"><Loader2 size={14} className="animate-spin" /> {tx("Recherche…")}</p>}
        {!loading && patients.length === 0 && (
          <p className="px-3 py-3 text-sm text-slate-500">{search ? tx("Aucun patient trouvé.") : tx("Aucun patient hospitalisé ou en attente. Recherchez par nom.")}</p>
        )}
        {!loading && patients.map((patient) => (
          <button key={patient.id} type="button" onClick={() => onChange(patient)} className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition hover:bg-white hover:shadow-sm dark:hover:bg-slate-800">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white text-xs font-semibold text-slate-600 shadow-sm dark:bg-slate-800 dark:text-slate-200">{txn(initials(patient.name))}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium text-slate-900 dark:text-white">{txn(patient.name)}</span>
              <span className="block text-xs text-slate-500">{txn([patient.age !== null ? `${patient.age} ans` : null, patient.bed ? `Lit ${patient.bed}` : null, patient.hospitalized ? "Hospitalisé" : patient.workflowStatus === "EN_ATTENTE_INFIRMERIE" ? "En attente infirmier" : null].filter(Boolean).join(" · "))}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

function StaffPicker({ value, onChange, service }: { value: string; onChange: (id: string) => void; service?: NursingServiceCode | null }) {
  const [team, setTeam] = useState<TeamMember[]>([]);
  useEffect(() => {
    fetchNursingTeam().then(setTeam).catch(() => setTeam([]));
  }, []);
  const members = useMemo(() => (service ? team.filter((member) => member.assignment?.primaryService === service) : team), [team, service]);
  return (
    <select value={value} onChange={(event) => onChange(event.target.value)} className={inputClass}>
      <option value="">{tx("Choisir l’infirmier évalué…")}</option>
      {members.map((member) => <option key={member.id} value={member.id}>{txn(member.name)}</option>)}
    </select>
  );
}

function Field({ field, value, onChange, theme }: { field: ActField; value: ActValue | undefined; onChange: (value: ActValue | undefined) => void; theme: FamilyTheme }) {
  const warn = fieldAlert(field, value);
  const label = (
    <span className="mb-1.5 flex items-baseline justify-between gap-2 text-sm font-medium text-slate-700 dark:text-slate-200">
      <span>{txn(field.label)}{field.required ? <span className="text-rose-500"> *</span> : null}</span>
      {field.type === "number" && field.unit ? <span className="text-xs font-normal text-slate-400">{txn(field.unit)}</span> : null}
    </span>
  );
  const hint = warn ? (
    <span className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-rose-600 dark:text-rose-400"><AlertTriangle size={13} />{txn(warn)}</span>
  ) : field.help ? <span className="mt-1.5 block text-xs text-slate-400">{txn(field.help)}</span> : null;
  const warnRing = warn ? "border-rose-300 ring-4 ring-rose-100 dark:border-rose-500/60 dark:ring-rose-500/10" : "";

  switch (field.type) {
    case "number":
      return (
        <label className="block">
          {txn(label)}
          <input type="number" inputMode="decimal" min={field.min} max={field.max} step={field.step ?? 1} value={value === undefined ? "" : String(value)}
            onChange={(event) => onChange(event.target.value === "" ? undefined : event.target.value)} className={`${inputClass} ${warnRing}`} />
          {txn(hint)}
        </label>
      );
    case "select":
      if (field.options.length <= 4 && field.options.every((option) => option.label.length <= 28)) {
        return (
          <div>
            {txn(label)}
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={txn(field.label)}>
              {field.options.map((option) => {
                const active = value === option.value;
                return (
                  <button key={option.value} type="button" role="radio" aria-checked={active} onClick={() => onChange(active && !field.required ? undefined : option.value)}
                    className={`rounded-xl border px-3 py-2 text-sm font-medium transition ${active
                      ? option.alert ? "border-rose-500 bg-rose-600 text-white shadow-sm" : `border-transparent ${theme.solid} shadow-sm`
                      : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"}`}>
                    {txn(option.label)}
                  </button>
                );
              })}
            </div>
            {txn(hint)}
          </div>
        );
      }
      return (
        <label className="block">
          {txn(label)}
          <select value={typeof value === "string" ? value : ""} onChange={(event) => onChange(event.target.value || undefined)} className={`${inputClass} ${warnRing}`}>
            <option value="">{tx("Choisir…")}</option>
            {field.options.map((option) => <option key={option.value} value={option.value}>{txn(option.label)}</option>)}
          </select>
          {txn(hint)}
        </label>
      );
    case "checklist": {
      const list = Array.isArray(value) ? value : [];
      const done = field.items.filter((item) => list.includes(item.value)).length;
      return (
        <div className="sm:col-span-2">
          <span className="mb-1.5 flex items-baseline justify-between gap-2 text-sm font-medium text-slate-700 dark:text-slate-200">
            <span>{txn(field.label)}{field.requireAll ? <span className="ml-1.5 text-xs font-normal text-slate-400">{tx("tout doit être coché")}</span> : null}</span>
            <span className={`text-xs ${field.requireAll && done === field.items.length ? theme.accent : "text-slate-400"}`}>{txn(done)}/{field.items.length}</span>
          </span>
          <div className="grid gap-2 sm:grid-cols-2">
            {field.items.map((item) => {
              const checked = list.includes(item.value);
              return (
                <button key={item.value} type="button" role="checkbox" aria-checked={checked}
                  onClick={() => onChange(checked ? list.filter((entry) => entry !== item.value) : [...list, item.value])}
                  className={`flex items-center gap-3 rounded-xl border px-3 py-2.5 text-left text-sm transition ${checked
                    ? "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-100"
                    : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"}`}>
                  <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${checked ? "border-emerald-500 bg-emerald-500 text-white" : "border-slate-300 dark:border-slate-600"}`}>
                    {checked && <Check size={13} strokeWidth={3} />}
                  </span>
                  {txn(item.label)}
                </button>
              );
            })}
          </div>
        </div>
      );
    }
    case "boolean":
      return (
        <div>
          {txn(label)}
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1 dark:border-slate-700 dark:bg-slate-900">
            {[true, false].map((option) => {
              const active = value === option;
              const alerting = field.alertWhen === option;
              return (
                <button key={String(option)} type="button" onClick={() => onChange(active ? undefined : option)}
                  className={`min-w-16 rounded-lg px-4 py-1.5 text-sm font-medium transition ${active
                    ? alerting ? "bg-rose-600 text-white shadow-sm" : "bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white"
                    : "text-slate-500 hover:text-slate-800 dark:text-slate-400"}`}>
                  {option ? tx("Oui") : tx("Non")}
                </button>
              );
            })}
          </div>
          {txn(hint)}
        </div>
      );
    case "textarea":
      return (
        <label className="block sm:col-span-2">
          {txn(label)}
          <textarea rows={3} maxLength={field.maxLength} value={typeof value === "string" ? value : ""} onChange={(event) => onChange(event.target.value)} className={`${inputClass} resize-y`} />
          <div className="mt-1 flex justify-end"><DictationButton value={typeof value === "string" ? value : ""} onChange={(next) => onChange(next.slice(0, field.maxLength ?? 2000))} /></div>
        </label>
      );
    case "date":
    case "time":
      return (
        <label className="block">
          {txn(label)}
          <input type={field.type} value={typeof value === "string" ? value : ""} onChange={(event) => onChange(event.target.value || undefined)} className={inputClass} />
        </label>
      );
    default:
      return (
        <label className="block">
          {txn(label)}
          <input maxLength={field.maxLength} value={typeof value === "string" ? value : ""} onChange={(event) => onChange(event.target.value)} className={inputClass} />
        </label>
      );
  }
}

/** The form of one gesture, built from the catalogue, with live alerts and score. */
export default function ActForm({ service, act, theme, presetPatient, staffService, onSaved, fixedPatient, onSubmit, submitLabel = "Enregistrer le geste" }: Props) {
  const [values, setValues] = useState<Record<string, ActValue>>({});
  const [patient, setPatient] = useState<NursingPatient | null>(presetPatient ?? null);
  const [subjectUserId, setSubjectUserId] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<SaveOutcome | null>(null);
  const Icon = iconFor(act.icon);

  useEffect(() => { setValues({}); setSaved(null); setError(null); setSubjectUserId(""); }, [act.code]);
  // Productivity journal: from the opening of the act to its recording (nothing clinical is measured).
  useEffect(() => { startWorkflow("NURSING_ACT"); return () => finishWorkflow("CANCELLED", "NURSING_ACT"); }, [act.code]);
  useEffect(() => { if (presetPatient) setPatient(presetPatient); }, [presetPatient]);

  const preview = act.compute ? computePreview(act.compute, values) : null;
  const previewAlert = act.compute ? computeAlert(act.compute, preview) : false;
  const missing = act.fields.filter((field) => (field.required || (field.type === "checklist" && field.requireAll && field.items.length > 0)) && (
    field.type === "checklist" && field.requireAll ? !Array.isArray(values[field.key]) || (values[field.key] as string[]).length !== field.items.length : isEmpty(values[field.key])
  ));
  const subjectMissing = (act.subject === "patient" && !patient && !fixedPatient) || (act.subject === "staff" && !subjectUserId);
  const liveAlerts = act.fields.filter((field) => fieldAlert(field, values[field.key])).length + (previewAlert ? 1 : 0);

  const setValue = (key: string, value: ActValue | undefined) => setValues((current) => {
    const next = { ...current };
    if (value === undefined) delete next[key]; else next[key] = value;
    return next;
  });

  const submit = async () => {
    setSaving(true);
    setError(null);
    try {
      const clean: Record<string, ActValue> = {};
      for (const field of act.fields) {
        const value = values[field.key];
        if (isEmpty(value)) continue;
        clean[field.key] = field.type === "number" ? Number(String(value).replace(",", ".")) : value;
      }
      if (onSubmit) {
        setSaved(await onSubmit(clean));
      } else {
        const result = await recordNursingAct({
          service,
          actCode: act.code,
          patientId: act.subject === "patient" ? patient?.id : undefined,
          subjectUserId: act.subject === "staff" ? subjectUserId : undefined,
          values: clean,
        });
        setSaved(result);
        onSaved?.(result);
      }
      finishWorkflow("SAVED", "NURSING_ACT");
      startWorkflow("NURSING_ACT");
      setValues({});
      setSubjectUserId("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Le geste n’a pas pu être enregistré.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm sm:p-6 dark:border-slate-800 dark:bg-slate-900">
      <header className="flex items-start gap-4">
        <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ring-1 ${theme.soft}`}><Icon size={22} /></span>
        <div className="min-w-0">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white">{txn(act.label)}</h2>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">{txn(act.description)}</p>
        </div>
      </header>

      {saved?.earlyWarning && (
        saved.earlyWarning.computed ? (
          <div className={`mt-3 rounded-2xl p-4 text-sm ${saved.earlyWarning.risk === "ELEVE" ? "bg-rose-600 text-white" : saved.earlyWarning.risk === "MOYEN" ? "bg-orange-100 text-orange-900" : saved.earlyWarning.risk === "FAIBLE_ALERTE_ROUGE" ? "bg-amber-100 text-amber-900" : "bg-slate-50 text-slate-800 dark:bg-slate-800 dark:text-slate-100"}`} role="status">
            <p className="font-semibold">{tx("NEWS2 :")} {txn(saved.earlyWarning.score) ?? "?"} — {txn(saved.earlyWarning.riskLabel)}</p>
            <p className="mt-1">{txn(saved.earlyWarning.response)}</p>
            {saved.earlyWarning.missing.length > 0 && <p className="mt-1 text-xs">{tx("Paramètres manquants :")} {txn(saved.earlyWarning.missing.join(", "))}</p>}
            {saved.earlyWarning.escalate && <p className="mt-1 text-xs font-semibold">{tx("Le médecin du patient (et le médecin de garde si le risque est élevé) a été prévenu.")}</p>}
            <p className="mt-1 text-xs">{tx("Prochaines constantes avant")} {txn(new Date(saved.earlyWarning.nextObservationDue).toLocaleString(appLocale(), { dateStyle: "short", timeStyle: "short" }))}.</p>
          </div>
        ) : <p className="mt-3 rounded-2xl bg-slate-50 p-3 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300">{tx("NEWS2 non calculé :")} {txn(saved.earlyWarning.reason)}</p>
      )}
      {saved && (
        <div className={`mt-5 flex items-start gap-3 rounded-2xl p-4 text-sm ${saved.alert ? "bg-rose-50 text-rose-900 dark:bg-rose-500/10 dark:text-rose-100" : "bg-emerald-50 text-emerald-900 dark:bg-emerald-500/10 dark:text-emerald-100"}`} role="status">
          {saved.alert ? <AlertTriangle size={18} className="mt-0.5 shrink-0" /> : <CheckCircle2 size={18} className="mt-0.5 shrink-0" />}
          <div>
            <p className="font-semibold">{txn(saved.title) ?? (saved.alert ? tx("Geste enregistré — situation à signaler au médecin") : tx("Geste enregistré"))}</p>
            {saved.alertReasons.length > 0 && <ul className="mt-1 list-disc space-y-0.5 pl-4">{saved.alertReasons.map((reason) => <li key={reason}>{txn(reason)}</li>)}</ul>}
          </div>
        </div>
      )}

      <div className="mt-6 space-y-6">
        {act.subject === "patient" && !fixedPatient && (
          <div>
            <p className="mb-2 flex items-center gap-2 text-sm font-medium text-slate-700 dark:text-slate-200"><UserRound size={15} /> {tx("Patient")}</p>
            <PatientPicker value={patient} onChange={setPatient} />
            {patient && <div className="mt-2"><PatientSummaryPanel patientId={patient.id} compact /></div>}
          </div>
        )}
        {act.subject === "staff" && (
          <div>
            <p className="mb-2 flex items-center gap-2 text-sm font-medium text-slate-700 dark:text-slate-200"><UserRound size={15} /> {tx("Infirmier évalué")}</p>
            <StaffPicker value={subjectUserId} onChange={setSubjectUserId} service={staffService} />
          </div>
        )}

        <div className="grid gap-x-5 gap-y-5 sm:grid-cols-2">
          {act.fields.map((field) => <Field key={field.key} field={field} value={values[field.key]} onChange={(value) => setValue(field.key, value)} theme={theme} />)}
        </div>

        {act.compute && (
          <div className={`flex items-center justify-between gap-4 rounded-2xl px-5 py-4 ${previewAlert ? "bg-rose-50 text-rose-900 dark:bg-rose-500/10 dark:text-rose-100" : "bg-slate-50 text-slate-800 dark:bg-slate-800/60 dark:text-slate-100"}`}>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide opacity-70">{txn(act.compute.label)}</p>
              {previewAlert && <p className="mt-0.5 text-sm font-medium">{txn(act.compute.alertLabel) ?? tx("À signaler")}</p>}
            </div>
            <p className="text-3xl font-semibold tabular-nums">{preview === null ? "—" : txn(preview)}<span className="ml-1 text-base font-medium opacity-60">{txn(act.compute.unit)}</span></p>
          </div>
        )}

        {error && <p className="rounded-2xl bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:bg-rose-500/10 dark:text-rose-200">{txn(error)}</p>}

        <div className="flex flex-col-reverse gap-3 border-t border-slate-100 pt-5 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {subjectMissing ? (act.subject === "patient" ? tx("Choisissez d’abord le patient.") : tx("Choisissez l’infirmier évalué."))
              : missing.length ? tr("À compléter : {0}.", missing.map((field) => field.label).join(", "))
              : liveAlerts ? tr("{0} point{1} à signaler {2} en évidence.", liveAlerts, liveAlerts > 1 ? "s" : "", liveAlerts > 1 ? "seront mis" : "sera mis")
              : tx("Prêt à enregistrer.")}
          </p>
          <button type="button" disabled={saving || subjectMissing || missing.length > 0} onClick={submit}
            className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-5 text-sm font-semibold shadow-sm transition disabled:cursor-not-allowed disabled:opacity-50 ${theme.solid}`}>
            {saving ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />}
            {txn(submitLabel)}
          </button>
        </div>
      </div>
    </section>
  );
}
