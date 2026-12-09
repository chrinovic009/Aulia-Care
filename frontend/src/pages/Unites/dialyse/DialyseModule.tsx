import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ageLabel, changeEpisodeStatus, createServiceRequest, fetchClinicUnits, fetchEpisode, fetchResources, fetchUnitHistory, genderLabel, openEpisode, patientName,
  personName, recordCareEvent, timeLabel, updateResource,
  type CareEpisode, type CareEvent, type CareResource, type CareUnit, type PatientSummary, type Worklist,
} from "../../../api/careWorkflow";
import { isQueued } from "../../../offline/offlineQueue";
import { fetchUnitEvents } from "../maternite/maternityApi";
import { ResourcesBoard } from "../ResourcesBoard";
import { canWrite, PatientSearch } from "../shared";
import { Badge, Button, Card, Dialog, Empty, Field, inputClass, Stat } from "../ui";
import { finishWorkflow, startWorkflow } from "../../../config/workflowTimer";
import { ACCESS_FIELDS, AssessmentBoard, BIOLOGY_FIELDS, Longitudinal, VascularAccess } from "./DialysisFollowUp";
import { appLocale, tr, tx, txn } from "../../../i18n";

export const DIALYSIS_TABS = [
  { id: "overview", label: "Tableau de bord" }, { id: "patients", label: "Patients dialysés" }, { id: "longitudinal", label: "Suivi longitudinal" },
  { id: "planning", label: "Programme des séances" }, { id: "pre", label: "Évaluation pré-dialyse" }, { id: "prescriptions", label: "Prescriptions" },
  { id: "sessions", label: "Séances en cours" }, { id: "access", label: "Accès vasculaires" }, { id: "post", label: "Bilan post-dialyse" },
  { id: "machines", label: "Machines & consommables" }, { id: "biology", label: "Analyses biologiques" }, { id: "incidents", label: "Complications & incidents" },
  { id: "reports", label: "Rapports & statistiques" },
] as const;
export type DialysisTab = (typeof DIALYSIS_TABS)[number]["id"];

/** Twelve-step session cycle. Mandatory documentation is enforced at closure (settings.closureRequirements). */
export const DIALYSIS_STEPS = [
  { code: "ARRIVAL", label: "Accueil" }, { code: "PRE_WEIGHT", label: "Pesée avant" }, { code: "PRE_ASSESSMENT", label: "Évaluation avant séance" },
  { code: "ACCESS_CHECK", label: "Contrôle de l’abord" }, { code: "MACHINE_PREP", label: "Préparation du générateur" }, { code: "CONNECTION", label: "Branchement" },
  { code: "START", label: "Début de séance" }, { code: "MONITORING", label: "Surveillance" }, { code: "END", label: "Fin de séance" },
  { code: "DISCONNECTION", label: "Débranchement / restitution" }, { code: "POST_ASSESSMENT", label: "Évaluation après séance" }, { code: "CLOSURE", label: "Bilan et clôture" },
] as const;
export const DIALYSIS_STAGE_LABELS = Object.fromEntries(DIALYSIS_STEPS.map((step) => [step.code, step.label]));
export const DIALYSIS_DEFAULT_SETTINGS = {
  stages: DIALYSIS_STEPS.map((step) => step.code), stageEventType: "DIALYSIS_STEP",
  closureRequirements: [
    { eventType: "DIALYSIS_PRE_ASSESSMENT", label: "Évaluation avant séance (poids, constantes)" },
    { eventType: "DIALYSIS_SESSION_PARAMETERS", label: "Paramètres de séance appliqués" },
    { eventType: "DIALYSIS_POST_ASSESSMENT", label: "Évaluation après séance (poids, constantes)" },
  ],
};
const DAYS = [["MON", "Lun"], ["TUE", "Mar"], ["WED", "Mer"], ["THU", "Jeu"], ["FRI", "Ven"], ["SAT", "Sam"], ["SUN", "Dim"]] as const;
const SLOTS = ["Matin", "Après-midi", "Soir"];

type Props = { worklist: Worklist; tab: DialysisTab; reload: () => void; openDossier: (episodeId: string) => void };
type FieldDef = { key: string; label: string; options?: string[]; long?: boolean };
type Prescription = CareEvent & { patientId?: string | null; patient?: PatientSummary };
const summaryOf = (fields: FieldDef[], values: Record<string, string>) => fields.filter((f) => values[f.key]).map((f) => `${f.label} : ${values[f.key]}`).join(" · ");
const stageOf = (episode: CareEpisode) => {
  return episode.stage ?? "ARRIVAL";
};
const num = (value: unknown) => { const n = Number(String(value ?? "").replace(",", ".").replace(/[^\d.-]/g, "")); return Number.isFinite(n) && String(value ?? "").trim() !== "" ? n : null; };

const PRESCRIPTION_FIELDS: FieldDef[] = [
  { key: "modality", label: "Modalité", options: ["Hémodialyse", "Hémodiafiltration", "Ultrafiltration isolée"] }, { key: "sessionsPerWeek", label: "Séances / semaine" },
  { key: "durationMinutes", label: "Durée prescrite (min)" }, { key: "dialyzer", label: "Dialyseur" }, { key: "bloodFlow", label: "Débit sang (ml/min)" },
  { key: "dialysateFlow", label: "Débit dialysat (ml/min)" }, { key: "bath", label: "Bain (K, Ca, Na, bicarbonate)" }, { key: "dryWeight", label: "Poids sec (kg)" },
  { key: "anticoagulation", label: "Anticoagulation (produit, dose)" }, { key: "access", label: "Abord vasculaire", options: ["Fistule artério-veineuse", "Pontage", "Cathéter tunnelisé", "Cathéter temporaire"] },
  { key: "days", label: "Jours (ex. Lun, Mer, Ven)" }, { key: "slot", label: "Créneau", options: SLOTS }, { key: "status", label: "Statut", options: ["En cours", "Suspendue", "Arrêtée"] },
  { key: "notes", label: "Remarques", long: true },
];
const PRE_FIELDS: FieldDef[] = [
  { key: "weight", label: "Poids avant (kg)" }, { key: "bloodPressure", label: "TA" }, { key: "heartRate", label: "FC" }, { key: "temperature", label: "T°" },
  { key: "oedema", label: "Œdèmes", options: ["Absents", "Présents"] }, { key: "dyspnea", label: "Dyspnée", options: ["Absente", "Présente"] },
  { key: "accessState", label: "État de l’abord" }, { key: "lastSessionEvents", label: "Depuis la dernière séance" }, { key: "notes", label: "Remarques", long: true },
];
const PARAMETERS_FIELDS: FieldDef[] = [
  { key: "machine", label: "Générateur utilisé" }, { key: "dialyzer", label: "Dialyseur" }, { key: "bloodFlow", label: "Débit sang (ml/min)" },
  { key: "ufGoal", label: "Ultrafiltration programmée (ml)" }, { key: "duration", label: "Durée programmée (min)" }, { key: "bath", label: "Bain" },
  { key: "anticoagulation", label: "Anticoagulation administrée" }, { key: "operator", label: "Programmé par (infirmier)" },
];
const MONITORING_FIELDS: FieldDef[] = [
  { key: "bloodPressure", label: "TA (ex. 130/80)" }, { key: "heartRate", label: "FC" }, { key: "bloodFlow", label: "Débit sang lu" }, { key: "arterialPressure", label: "Pression artérielle (circuit)" },
  { key: "venousPressure", label: "Pression veineuse (circuit)" }, { key: "tmp", label: "PTM" }, { key: "ufCumulative", label: "UF cumulée (ml)" },
  { key: "symptoms", label: "Symptômes" }, { key: "actions", label: "Actions réalisées par l’équipe", long: true },
];
const POST_FIELDS: FieldDef[] = [
  { key: "weight", label: "Poids après (kg)" }, { key: "bloodPressure", label: "TA" }, { key: "heartRate", label: "FC" }, { key: "ufAchieved", label: "UF réalisée (ml)" },
  { key: "effectiveDuration", label: "Durée effective (min)" }, { key: "hemostasis", label: "Hémostase de l’abord", options: ["Normale", "Prolongée", "Difficile"] },
  { key: "condition", label: "État à la sortie" }, { key: "notes", label: "Remarques", long: true },
];
const INCIDENT_FIELDS: FieldDef[] = [
  { key: "type", label: "Type", options: ["Hypotension", "Crampes", "Malaise", "Coagulation du circuit", "Alarme générateur", "Saignement de l’abord", "Fièvre / frissons", "Autre"] },
  { key: "severity", label: "Gravité constatée", options: ["Mineure", "Modérée", "Grave"] }, { key: "description", label: "Description", long: true }, { key: "actions", label: "Mesures prises", long: true },
];
const MAINTENANCE_FIELDS: FieldDef[] = [
  { key: "machine", label: "Générateur" }, { key: "kind", label: "Intervention", options: ["Désinfection", "Détartrage", "Contrôle de conductivité", "Maintenance préventive", "Réparation"] },
  { key: "result", label: "Résultat", options: ["Conforme", "Non conforme"] }, { key: "by", label: "Réalisé par" }, { key: "notes", label: "Remarques", long: true },
];
const CONSUMABLE_FIELDS: FieldDef[] = [
  { key: "dialyzer", label: "Dialyseur (réf., lot)" }, { key: "lines", label: "Lignes" }, { key: "needles", label: "Aiguilles / kit cathéter" },
  { key: "concentrate", label: "Concentré / bain" }, { key: "saline", label: "Sérum physiologique" }, { key: "other", label: "Autres", long: true },
];

function EventForm({ title, fields, onSubmit, onClose, initial }: { title: string; fields: FieldDef[]; onSubmit: (values: Record<string, string>) => Promise<void>; onClose: () => void; initial?: Record<string, string> }) {
  const [values, setValues] = useState<Record<string, string>>(initial ?? {});
  return (
    <Dialog title={txn(title)} onClose={onClose} wide>
      <div className="grid gap-3 md:grid-cols-3">
        {fields.map((field) => (
          <div key={field.key} className={field.long ? "md:col-span-3" : ""}>
            <Field label={txn(field.label)}>
              {field.options ? <select className={inputClass} value={values[field.key] ?? ""} onChange={(e) => setValues({ ...values, [field.key]: e.target.value })}><option value="">—</option>{field.options.map((o) => <option key={o}>{txn(o)}</option>)}</select>
                : field.long ? <textarea className={inputClass} rows={2} value={values[field.key] ?? ""} onChange={(e) => setValues({ ...values, [field.key]: e.target.value })} />
                : <input className={inputClass} value={values[field.key] ?? ""} onChange={(e) => setValues({ ...values, [field.key]: e.target.value })} />}
            </Field>
          </div>
        ))}
      </div>
      <p className="mt-2 text-xs text-slate-500">{tx("Valeurs relevées et saisies par l’équipe. Aulia Care ne pilote jamais le générateur. Disponible hors ligne.")}</p>
      <div className="mt-4 flex justify-end gap-2"><Button tone="ghost" onClick={onClose}>{tx("Annuler")}</Button>
        <Button disabled={!Object.values(values).some((v) => v.trim())} onClick={() => void onSubmit(Object.fromEntries(Object.entries(values).filter(([, v]) => v.trim()).map(([k, v]) => [k, v.trim()])))}>{tx("Enregistrer")}</Button></div>
    </Dialog>
  );
}

export function DialyseModule({ worklist, tab, reload, openDossier }: Props) {
  const { unit, unitRole, episodes } = worklist;
  const writable = canWrite(unitRole);
  const [resources, setResources] = useState<CareResource[]>([]);
  const [prescriptions, setPrescriptions] = useState<Prescription[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [form, setForm] = useState<null | { kind: string; title: string; fields: FieldDef[]; type: string; episode?: CareEpisode; patientId?: string; initial?: Record<string, string> }>(null);
  const [newPatient, setNewPatient] = useState(false);
  const [curveOf, setCurveOf] = useState<CareEpisode | null>(null);

  const loadAux = useCallback(() => {
    void fetchResources(unit.id).then(setResources).catch(() => undefined);
    void fetchUnitEvents(unit.id, { types: ["DIALYSIS_PRESCRIPTION"], from: new Date(Date.now() - 3 * 365 * 86_400_000).toISOString() }).then(setPrescriptions).catch(() => undefined);
  }, [unit.id]);
  useEffect(() => { loadAux(); }, [loadAux, worklist.generatedAt]);
  const refresh = () => { reload(); loadAux(); };
  useEffect(() => { if (form) startWorkflow("DIALYSIS_EVENT"); else finishWorkflow("CANCELLED", "DIALYSIS_EVENT"); }, [form]);

  /** Current prescription of each patient = the latest one documented. */
  const current = useMemo(() => {
    const map = new Map<string, Prescription>();
    for (const item of prescriptions) if (item.patientId) map.set(item.patientId, item);
    return [...map.values()].sort((a, b) => patientName(a.patient).localeCompare(patientName(b.patient)));
  }, [prescriptions]);
  const active = current.filter((item) => item.payload?.status === "En cours");
  const machines = resources.filter((item) => item.kind === "MACHINE");
  const sessions = episodes;
  const inProgress = sessions.filter((episode) => ["CONNECTION", "START", "MONITORING", "END"].includes(stageOf(episode)));

  const documentEvent = async (target: { episodeId?: string; patientId?: string }, type: string, label: string, fields: FieldDef[], values: Record<string, string>) => {
    try {
      const saved = await recordCareEvent({ careUnitId: unit.id, ...target, type, summary: summaryOf(fields, values) || label, payload: values }, label);
      setNotice(isQueued(saved) ? "Hors ligne : saisie gardée sur l’appareil, envoyée au retour du réseau." : `${label} enregistré(e).`);
      finishWorkflow("SAVED", "DIALYSIS_EVENT"); setForm(null); refresh();
    } catch { /* reported globally */ }
  };
  const step = async (episode: CareEpisode, code: string) => {
    if (code === "CLOSURE") {
      try { const fresh = await fetchEpisode(episode.id); await changeEpisodeStatus(episode.id, { version: fresh.version, status: "COMPLETED", outcome: "SESSION_COMPLETED" }); refresh(); }
      catch { /* the server lists the missing mandatory documentation */ }
      return;
    }
    try {
      const saved = await recordCareEvent({ careUnitId: unit.id, episodeId: episode.id, type: "DIALYSIS_STEP", summary: DIALYSIS_STAGE_LABELS[code], payload: { stage: code } }, `${DIALYSIS_STAGE_LABELS[code]} · ${patientName(episode.patient)}`);
      setNotice(isQueued(saved) ? "Hors ligne : étape horodatée, envoyée au retour du réseau." : null);
      refresh();
    } catch { /* reported globally */ }
  };
  const startSession = async (patientId: string) => {
    try { await openEpisode({ careUnitId: unit.id, patientId, start: true, stage: "ARRIVAL", reason: "Séance de dialyse" }); refresh(); } catch { /* reported globally */ }
  };

  const nextAction = (episode: CareEpisode) => {
    const stage = stageOf(episode);
    const index = DIALYSIS_STEPS.findIndex((item) => item.code === stage);
    const next = DIALYSIS_STEPS[index + 1];
    const forms: Record<string, () => void> = {
      PRE_ASSESSMENT: () => setForm({ kind: "pre", title: `Évaluation avant séance — ${patientName(episode.patient)}`, fields: PRE_FIELDS, type: "DIALYSIS_PRE_ASSESSMENT", episode }),
      START: () => setForm({ kind: "params", title: `Paramètres de séance — ${patientName(episode.patient)}`, fields: PARAMETERS_FIELDS, type: "DIALYSIS_SESSION_PARAMETERS", episode }),
      POST_ASSESSMENT: () => setForm({ kind: "post", title: `Évaluation après séance — ${patientName(episode.patient)}`, fields: POST_FIELDS, type: "DIALYSIS_POST_ASSESSMENT", episode }),
    };
    return (
      <>
        {forms[stage] && <Button small tone="secondary" onClick={forms[stage]}>{tx("Saisir")}</Button>}
        {["START", "MONITORING"].includes(stage) && <Button small tone="secondary" onClick={() => setForm({ kind: "mon", title: `Surveillance — ${patientName(episode.patient)}`, fields: MONITORING_FIELDS, type: "DIALYSIS_MONITORING", episode })}>{tx("Relevé")}</Button>}
        {next && <Button small tone={next.code === "CLOSURE" ? "danger" : "primary"} onClick={() => void step(episode, next.code)}>→ {txn(next.label)}</Button>}
      </>
    );
  };
  const sessionRow = (episode: CareEpisode, actions?: React.ReactNode) => {
    const machine = episode.resources?.find((item) => item.kind === "MACHINE");
    return (
      <li key={episode.id} className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button type="button" className="text-left" onClick={() => openDossier(episode.id)}>
            <p className="font-semibold">{txn(patientName(episode.patient))} <span className="text-xs font-normal text-slate-500">{txn([genderLabel(episode.patient.gender), ageLabel(episode.patient)].filter(Boolean).join(" · "))}</span></p>
            <p className="text-xs text-slate-500">{txn(DIALYSIS_STAGE_LABELS[stageOf(episode)]) ?? txn(stageOf(episode))} {tx("· arrivée")} {txn(timeLabel(episode.startedAt ?? episode.createdAt))}{machine ? ` · ${machine.code}` : ""}</p>
          </button>
          {writable && <div className="flex flex-wrap gap-1">{txn(actions)}</div>}
        </div>
        <ol className="mt-2 flex flex-wrap gap-1 text-xs">{DIALYSIS_STEPS.map((item, index) => (
          <li key={item.code} className={`rounded px-1.5 py-0.5 ${index <= DIALYSIS_STEPS.findIndex((s) => s.code === stageOf(episode)) ? "bg-aulia-teal/15 text-aulia-navy dark:text-aulia-mist" : "bg-slate-100 text-slate-400 dark:bg-slate-800"}`}>{txn(index + 1)}. {txn(item.label)}</li>
        ))}</ol>
      </li>
    );
  };
  const patientRow = (item: Prescription, actions?: React.ReactNode) => (
    <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3 text-sm dark:border-slate-800">
      <div>
        <p className="font-semibold">{txn(patientName(item.patient))} {item.payload?.status && item.payload.status !== "En cours" ? <Badge tone="amber">{txn(String(item.payload.status))}</Badge> : null}</p>
        <p className="text-xs text-slate-500">{txn([item.payload?.modality, item.payload?.days, item.payload?.slot, item.payload?.durationMinutes ? `${item.payload.durationMinutes} min` : null, item.payload?.dryWeight ? `poids sec ${item.payload.dryWeight} kg` : null, item.payload?.access].filter(Boolean).join(" · "))}</p>
        <p className="text-xs text-slate-400">{tx("Prescription du")} {txn(timeLabel(item.occurredAt))} · {txn(personName(item.author))}</p>
      </div>
      {writable && <div className="flex flex-wrap gap-1">{txn(actions)}</div>}
    </li>
  );

  let content: React.ReactNode = null;
  switch (tab) {
    case "overview":
      content = (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3 xl:grid-cols-6">
            <Stat label={tx("Patients suivis")} value={active.length} />
            <Stat label={tx("Séances ouvertes")} value={sessions.length} />
            <Stat label={tx("En cours de dialyse")} value={inProgress.length} />
            <Stat label={tx("Générateurs disponibles")} value={`${machines.filter((m) => m.status === "AVAILABLE").length} / ${machines.length}`} />
            <Stat label={tx("En maintenance")} value={machines.filter((m) => m.status === "MAINTENANCE").length} tone={machines.some((m) => m.status === "MAINTENANCE") ? "amber" : undefined} />
            <Stat label={tx("Prévus aujourd’hui")} value={active.filter((item) => planned(item, new Date())).length} />
          </div>
          <Card title={tx("Séances du jour")}>{sessions.length ? <ul className="space-y-2">{sessions.map((episode) => sessionRow(episode, nextAction(episode)))}</ul> : <Empty>{tx("Aucune séance ouverte.")}</Empty>}</Card>
        </div>
      );
      break;
    case "patients":
      content = (
        <Card title={tr("Patients en dialyse ({0})", active.length)} actions={writable ? <Button small onClick={() => setNewPatient(true)}>{tx("Inscrire un patient")}</Button> : undefined}>
          {!current.length ? <Empty>{tx("Aucun patient. Inscrivez un patient avec sa prescription.")}</Empty> : (
            <ul className="space-y-2">{current.map((item) => patientRow(item, <>
              {item.payload?.status === "En cours" && !sessions.some((episode) => episode.patientId === item.patientId) && <Button small onClick={() => void startSession(item.patientId!)}>{tx("Ouvrir la séance")}</Button>}
            </>))}</ul>
          )}
        </Card>
      );
      break;
    case "longitudinal":
      content = <div className="space-y-4"><Longitudinal unitId={unit.id} patients={current} /><PatientRecords unitId={unit.id} patients={current} /></div>;
      break;
    case "pre":
    case "post":
      content = <AssessmentBoard kind={tab} sessions={sessions} prescriptions={current} renderRow={(id, note) => { const episode = sessions.find((item) => item.id === id)!; return <div key={id}>{note && <p className="mb-1 text-xs text-slate-500">{txn(note)}</p>}{txn(sessionRow(episode, <>
        <Button small tone="secondary" onClick={() => setForm(tab === "pre" ? { kind: "pre", title: `Évaluation avant séance — ${patientName(episode.patient)}`, fields: PRE_FIELDS, type: "DIALYSIS_PRE_ASSESSMENT", episode } : { kind: "post", title: `Évaluation après séance — ${patientName(episode.patient)}`, fields: POST_FIELDS, type: "DIALYSIS_POST_ASSESSMENT", episode })}>{tab === "pre" ? tx("Évaluer") : tx("Bilan")}</Button>{txn(nextAction(episode))}</>))}</div>; }} />;
      break;
    case "access":
      content = <VascularAccess unitId={unit.id} patients={current} writable={writable} refreshKey={worklist.generatedAt} onDocument={(item) => setForm({ kind: "access", title: `Accès vasculaire — ${patientName(item.patient)}`, fields: ACCESS_FIELDS, type: "DIALYSIS_ACCESS", patientId: item.patientId! })} />;
      break;
    case "biology":
      content = <Card title={tx("Analyses biologiques")}>{!current.length ? <Empty>{tx("Aucun patient.")}</Empty> : <ul className="space-y-2">{current.map((item) => patientRow(item, <Button small tone="secondary" onClick={() => setForm({ kind: "bio", title: `Bilan biologique — ${patientName(item.patient)}`, fields: BIOLOGY_FIELDS, type: "DIALYSIS_BIOLOGY", patientId: item.patientId! })}>{tx("Saisir un bilan")}</Button>))}</ul>}
        <p className="mt-2 text-xs text-slate-500">{tx("Les résultats et leur évolution (réduction de l’urée calculée) s’affichent dans « Suivi longitudinal ». Les analyses demandées au laboratoire restent dans le dossier du patient.")}</p></Card>;
      break;
    case "planning":
      content = <Planning patients={active} />;
      break;
    case "sessions":
      content = <Card title={tx("Séances en cours")}>{notice && <p className="mb-2 text-sm">{txn(notice)}</p>}{sessions.length ? <ul className="space-y-2">{sessions.map((episode) => sessionRow(episode, <>
        {txn(nextAction(episode))}
        {["CONNECTION", "START", "MONITORING", "END"].includes(stageOf(episode)) && <Button small tone="secondary" onClick={() => setCurveOf(episode)}>{tx("Courbes")}</Button>}
        {!episode.resources?.some((item) => item.kind === "MACHINE") && machines.some((m) => m.status === "AVAILABLE") && (
          <select className={`${inputClass} w-auto`} value="" onChange={(e) => { const machine = machines.find((m) => m.id === e.target.value); if (machine) void updateResource(machine.id, { version: machine.version, assignedEpisodeId: episode.id }).then(refresh).catch(() => undefined); }}>
            <option value="">{tx("Générateur…")}</option>{machines.filter((m) => m.status === "AVAILABLE").map((m) => <option key={m.id} value={m.id}>{txn(m.code)} · {txn(m.label)}</option>)}
          </select>
        )}
      </>))}</ul> : <Empty>{tx("Aucune séance ouverte. Ouvrez-la depuis l’onglet Patients ou Planning.")}</Empty>}
        <p className="mt-2 text-xs text-slate-500">{tx("La clôture est refusée tant que l’évaluation avant séance, les paramètres appliqués et l’évaluation après séance ne sont pas documentés.")}</p></Card>;
      break;
    case "prescriptions":
      content = <Card title={tx("Prescriptions de dialyse (la plus récente fait foi)")}>{!current.length ? <Empty>{tx("Aucune prescription.")}</Empty> : (
        <ul className="space-y-2">{current.map((item) => patientRow(item, <Button small tone="secondary" onClick={() => setForm({
          kind: "rx", title: `Nouvelle prescription — ${patientName(item.patient)}`, fields: PRESCRIPTION_FIELDS, type: "DIALYSIS_PRESCRIPTION", patientId: item.patientId!,
          initial: Object.fromEntries(Object.entries(item.payload ?? {}).map(([k, v]) => [k, String(v ?? "")])),
        })}>{tx("Modifier (nouvelle version)")}</Button>))}</ul>
      )}</Card>;
      break;
    case "machines":
      content = <div className="space-y-4"><ResourcesBoard unitId={unit.id} kind="MACHINE" title={tx("Générateurs de dialyse")} resources={resources} role={unitRole} reload={loadAux} detailFields={[{ key: "serial", label: "N° de série" }, { key: "model", label: "Modèle" }, { key: "lastDisinfection", label: "Dernière désinfection" }]} />
        <Consumables unitId={unit.id} sessions={sessions} writable={writable} onUse={(episode) => setForm({ kind: "cons", title: `Consommables — ${patientName(episode.patient)}`, fields: CONSUMABLE_FIELDS, type: "CONSUMABLE_USED", episode })} />
        <Maintenance unitId={unit.id} writable={writable} onLog={() => setForm({ kind: "maint", title: "Maintenance d’un générateur", fields: MAINTENANCE_FIELDS, type: "MACHINE_MAINTENANCE" })} /></div>;
      break;
    case "incidents":
      content = <Incidents unitId={unit.id} sessions={sessions} writable={writable} onDeclare={(episode) => setForm({ kind: "inc", title: `Incident — ${patientName(episode.patient)}`, fields: INCIDENT_FIELDS, type: "DIALYSIS_INCIDENT", episode })} />;
      break;
    case "reports":
      content = <Reports unitId={unit.id} />;
      break;
  }

  return (
    <>
      {txn(content)}
      {form && <EventForm title={txn(form.title)} fields={form.fields} initial={form.initial} onClose={() => setForm(null)}
        onSubmit={(values) => documentEvent(form.episode ? { episodeId: form.episode.id } : form.patientId ? { patientId: form.patientId } : {}, form.type, form.title.split(" — ")[0], form.fields, values)} />}
      {newPatient && <EnrolDialog onClose={() => setNewPatient(false)} onPick={(patient) => { setNewPatient(false); setForm({ kind: "rx", title: `Prescription — ${patientName(patient)}`, fields: PRESCRIPTION_FIELDS, type: "DIALYSIS_PRESCRIPTION", patientId: patient.id, initial: { status: "En cours" } }); }} />}
      {curveOf && <CurvesDialog episode={curveOf} onClose={() => setCurveOf(null)} />}
    </>
  );
}

function planned(item: Prescription, date: Date) {
  const days = String(item.payload?.days ?? "").toLowerCase();
  const code = DAYS[(date.getDay() + 6) % 7][1].toLowerCase();
  return days.includes(code);
}

function Planning({ patients }: { patients: Prescription[] }) {
  return (
    <Card title={tx("Planning hebdomadaire (selon les jours et créneaux prescrits)")}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[800px] text-left text-sm">
          <thead className="text-xs uppercase text-slate-500"><tr><th className="p-2">{tx("Créneau")}</th>{DAYS.map(([code, label]) => <th key={code} className="p-2">{txn(label)}</th>)}</tr></thead>
          <tbody>{SLOTS.map((slot) => (
            <tr key={slot} className="border-t border-slate-100 align-top dark:border-slate-800">
              <td className="p-2 font-semibold">{txn(slot)}</td>
              {DAYS.map(([code, label]) => (
                <td key={code} className="p-2">
                  {patients.filter((item) => String(item.payload?.slot ?? "") === slot && String(item.payload?.days ?? "").toLowerCase().includes(label.toLowerCase())).map((item) => (
                    <p key={item.id} className="mb-1 rounded bg-aulia-mist px-1.5 py-0.5 text-xs dark:bg-aulia-teal/10">{txn(patientName(item.patient))}</p>
                  ))}
                </td>
              ))}
            </tr>
          ))}</tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-slate-500">{tx("Le planning se met à jour avec chaque nouvelle prescription (jours, créneau). Les patients sans créneau n’apparaissent pas.")}</p>
    </Card>
  );
}

function EnrolDialog({ onClose, onPick }: { onClose: () => void; onPick: (patient: PatientSummary) => void }) {
  return <Dialog title={tx("Inscrire un patient en dialyse")} onClose={onClose}><Field label={tx("Dossier du patient")}><PatientSearch onPick={onPick} /></Field><p className="mt-2 text-xs text-slate-500">{tx("La prescription initiale est saisie à l’étape suivante par le néphrologue.")}</p></Dialog>;
}

function PatientRecords({ unitId, patients }: { unitId: string; patients: Prescription[] }) {
  const [patientId, setPatientId] = useState("");
  const [events, setEvents] = useState<CareEvent[]>([]);
  useEffect(() => {
    if (!patientId) { setEvents([]); return; }
    void fetchUnitEvents(unitId, { types: ["DIALYSIS_PRESCRIPTION", "DIALYSIS_MONITORING", "DIALYSIS_INCIDENT", "CONSUMABLE_USED", "RESULT_REPORTED"], patientId, from: new Date(Date.now() - 365 * 86_400_000).toISOString() }).then(setEvents).catch(() => setEvents([]));
  }, [unitId, patientId]);
  return (
    <Card title={tx("Dossier de dialyse")}>
      <Field label={tx("Patient")}><select className={inputClass} value={patientId} onChange={(e) => setPatientId(e.target.value)}><option value="">{tx("Choisir…")}</option>{patients.map((item) => <option key={item.id} value={item.patientId ?? ""}>{txn(patientName(item.patient))}</option>)}</select></Field>
      {patientId && (events.length ? <ol className="mt-3 space-y-1 text-sm">{[...events].reverse().map((event) => <li key={event.id} className="rounded-lg border border-slate-100 p-2 dark:border-slate-800"><span className="text-xs text-slate-500">{txn(timeLabel(event.occurredAt))} · {event.type === "DIALYSIS_PRESCRIPTION" ? tx("Prescription") : event.type === "DIALYSIS_INCIDENT" ? tx("Incident") : event.type === "CONSUMABLE_USED" ? tx("Consommables") : event.type === "RESULT_REPORTED" ? tx("Résultat") : tx("Surveillance")}</span><p>{txn(event.summary)}</p></li>)}</ol> : <p className="mt-2 text-sm text-slate-500">{tx("Aucune donnée sur 12 mois.")}</p>)}
      <p className="mt-2 text-xs text-slate-500">{tx("Chaque séance a aussi son dossier complet (cliquer sur le patient dans l’onglet Séances ou Historique).")}</p>
    </Card>
  );
}

function CurvesDialog({ episode, onClose }: { episode: CareEpisode; onClose: () => void }) {
  const [entries, setEntries] = useState<CareEvent[] | null>(null);
  useEffect(() => { void fetchEpisode(episode.id).then((detail) => setEntries(detail.events.filter((event) => event.type === "DIALYSIS_MONITORING" && !detail.events.some((other) => other.correctsEventId === event.id)))).catch(() => setEntries([])); }, [episode.id]);
  const series = (key: string, pick: (value: unknown) => number | null) => (entries ?? []).map((event) => ({ at: new Date(event.occurredAt).getTime(), value: pick(event.payload?.[key]) })).filter((p) => p.value !== null) as Array<{ at: number; value: number }>;
  const systolic = series("bloodPressure", (v) => num(String(v ?? "").split("/")[0]));
  const flow = series("bloodFlow", num);
  const venous = series("venousPressure", num);
  const chart = (title: string, points: Array<{ at: number; value: number }>, color: string) => {
    if (points.length < 1) return <p key={title} className="text-xs text-slate-500">{txn(title)} {tx(": aucune valeur.")}</p>;
    const W = 620, H = 120, min = Math.min(...points.map((p) => p.value)), max = Math.max(...points.map((p) => p.value)), t0 = points[0].at, t1 = Math.max(points[points.length - 1].at, t0 + 60_000);
    const x = (t: number) => 40 + ((t - t0) / (t1 - t0)) * (W - 50), y = (v: number) => 10 + (1 - (v - min) / (max - min || 1)) * (H - 30);
    return (
      <svg key={title} viewBox={`0 0 ${W} ${H}`} className="w-full rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950" role="img" aria-label={txn(title)}>
        <text x="40" y="12" fontSize="11" fill="#0A1D3A">{txn(title)} ({txn(min)}–{txn(max)})</text>
        <polyline fill="none" stroke={color} strokeWidth="2" points={points.map((p) => `${x(p.at)},${y(p.value)}`).join(" ")} />
        {points.map((p, i) => <g key={i}><circle cx={x(p.at)} cy={y(p.value)} r="3" fill={color} /><text x={x(p.at)} y={H - 6} fontSize="9" textAnchor="middle" fill="#64748b">{txn(new Date(p.at).toLocaleTimeString(appLocale(), { hour: "2-digit", minute: "2-digit" }))}</text></g>)}
      </svg>
    );
  };
  return (
    <Dialog title={tr("Courbes de séance — {0}", patientName(episode.patient))} onClose={onClose} wide>
      {!entries ? <p className="text-sm text-slate-500">{tx("Chargement…")}</p> : <div className="space-y-2">{txn(chart("TA systolique", systolic, "#dc2626"))}{txn(chart("Débit sang (ml/min)", flow, "#0d9488"))}{txn(chart("Pression veineuse", venous, "#2563eb"))}</div>}
      <p className="mt-2 text-xs text-slate-500">{tx("Courbes tracées à partir des relevés saisis. Aucune consigne n’est envoyée au générateur.")}</p>
    </Dialog>
  );
}

function Consumables({ unitId, sessions, writable, onUse }: { unitId: string; sessions: CareEpisode[]; writable: boolean; onUse: (episode: CareEpisode) => void }) {
  const [pharmacy, setPharmacy] = useState<CareUnit | null>(null);
  const [request, setRequest] = useState({ label: "", reason: "" });
  const [sent, setSent] = useState<string | null>(null);
  const [events, setEvents] = useState<CareEvent[]>([]);
  useEffect(() => {
    void fetchClinicUnits().then((units) => setPharmacy(units.find((item) => item.kind === "PHARMACY") ?? null)).catch(() => undefined);
    void fetchUnitEvents(unitId, { types: ["CONSUMABLE_USED"], from: new Date(Date.now() - 30 * 86_400_000).toISOString() }).then(setEvents).catch(() => undefined);
  }, [unitId]);
  const ask = async () => {
    if (!pharmacy || !sessions[0]) return;
    try {
      await createServiceRequest({ patientId: sessions[0].patientId, requesterUnitId: unitId, performerUnitId: pharmacy.id, category: "STOCK", code: "REAPPRO-DIALYSE", label: request.label.trim(), reason: request.reason.trim() || undefined, priority: "URGENT" });
      setSent("Demande envoyée à la pharmacie."); setRequest({ label: "", reason: "" });
    } catch { /* reported globally */ }
  };
  return (
    <div className="space-y-4">
      <Card title={tx("Consommables par séance")}>{sessions.length ? <ul className="space-y-1 text-sm">{sessions.map((episode) => <li key={episode.id} className="flex justify-between gap-2"><span>{txn(patientName(episode.patient))}</span>{writable && <Button small tone="secondary" onClick={() => onUse(episode)}>{tx("Déclarer les consommables")}</Button>}</li>)}</ul> : <Empty>{tx("Aucune séance ouverte.")}</Empty>}</Card>
      <Card title={tx("Réapprovisionnement (lien avec la pharmacie)")}>
        {!pharmacy ? <Empty>{tx("Aucune unité « Pharmacie » n’est déclarée : créez-la dans Administration › Unités de soins pour envoyer les demandes de stock.")}</Empty> : (
          <div className="grid gap-2 md:grid-cols-[2fr_2fr_auto]">
            <input className={inputClass} placeholder={tx("Articles et quantités (ex. 20 dialyseurs F8)")} value={request.label} onChange={(e) => setRequest({ ...request, label: e.target.value })} />
            <input className={inputClass} placeholder={tx("Motif (stock bas, rupture…)")} value={request.reason} onChange={(e) => setRequest({ ...request, reason: e.target.value })} />
            <Button disabled={!writable || request.label.trim().length < 2 || !sessions.length} onClick={() => void ask()}>{tx("Envoyer")}</Button>
          </div>
        )}
        {sent && <p className="mt-2 text-sm">{txn(sent)}</p>}
        <p className="mt-2 text-xs text-slate-500">{tx("La demande est suivie par la pharmacie dans ses unités (acceptée → en cours → terminée). Le stock officiel reste géré dans le module Pharmacie.")}</p>
      </Card>
      <Card title={tx("Consommés sur 30 jours")}>{events.length ? <ul className="space-y-1 text-sm">{[...events].reverse().map((event) => <li key={event.id}><span className="text-xs text-slate-500">{txn(timeLabel(event.occurredAt))}</span> {txn(event.summary)}</li>)}</ul> : <Empty>{tx("Aucune déclaration.")}</Empty>}</Card>
    </div>
  );
}

function Incidents({ unitId, sessions, writable, onDeclare }: { unitId: string; sessions: CareEpisode[]; writable: boolean; onDeclare: (episode: CareEpisode) => void }) {
  const [events, setEvents] = useState<CareEvent[]>([]);
  useEffect(() => { void fetchUnitEvents(unitId, { types: ["DIALYSIS_INCIDENT"], from: new Date(Date.now() - 90 * 86_400_000).toISOString() }).then(setEvents).catch(() => undefined); }, [unitId]);
  return (
    <div className="space-y-4">
      <Card title={tx("Déclarer un incident")}>{sessions.length ? <ul className="space-y-1 text-sm">{sessions.map((episode) => <li key={episode.id} className="flex justify-between gap-2"><span>{txn(patientName(episode.patient))}</span>{writable && <Button small tone="danger" onClick={() => onDeclare(episode)}>{tx("Incident")}</Button>}</li>)}</ul> : <Empty>{tx("Aucune séance ouverte.")}</Empty>}</Card>
      <Card title={tr("Incidents sur 90 jours ({0})", events.length)}>{events.length ? <ul className="space-y-1 text-sm">{[...events].reverse().map((event) => <li key={event.id} className="rounded-lg border border-slate-100 p-2 dark:border-slate-800"><span className="text-xs text-slate-500">{txn(timeLabel(event.occurredAt))} · {txn(personName(event.author))}</span><p>{txn(event.summary)}</p></li>)}</ul> : <Empty>{tx("Aucun incident déclaré.")}</Empty>}</Card>
    </div>
  );
}

function Maintenance({ unitId, writable, onLog }: { unitId: string; writable: boolean; onLog: () => void }) {
  const [events, setEvents] = useState<CareEvent[]>([]);
  useEffect(() => { void fetchUnitEvents(unitId, { types: ["MACHINE_MAINTENANCE"], from: new Date(Date.now() - 180 * 86_400_000).toISOString() }).then(setEvents).catch(() => undefined); }, [unitId]);
  return (
    <Card title={tx("Journal de maintenance des générateurs")} actions={writable ? <Button small onClick={onLog}>{tx("Consigner une intervention")}</Button> : undefined}>
      {events.length ? <ul className="space-y-1 text-sm">{[...events].reverse().map((event) => <li key={event.id} className="rounded-lg border border-slate-100 p-2 dark:border-slate-800"><span className="text-xs text-slate-500">{txn(timeLabel(event.occurredAt))} · {txn(personName(event.author))}</span><p>{txn(event.summary)}</p></li>)}</ul> : <Empty>{tx("Aucune intervention consignée sur 6 mois.")}</Empty>}
      <p className="mt-2 text-xs text-slate-500">{tx("Pour retirer un générateur du service, passez-le « En maintenance » dans l’onglet Machines (motif obligatoire).")}</p>
    </Card>
  );
}

function Reports({ unitId }: { unitId: string }) {
  const [days, setDays] = useState(30);
  const [sessions, setSessions] = useState<CareEpisode[]>([]);
  const [incidents, setIncidents] = useState<CareEvent[]>([]);
  useEffect(() => {
    void fetchUnitHistory(unitId, days).then(setSessions).catch(() => setSessions([]));
    void fetchUnitEvents(unitId, { types: ["DIALYSIS_INCIDENT"], from: new Date(Date.now() - days * 86_400_000).toISOString() }).then(setIncidents).catch(() => setIncidents([]));
  }, [unitId, days]);
  const completed = sessions.filter((item) => item.status === "COMPLETED").length;
  const patients = new Set(sessions.map((item) => item.patientId)).size;
  const byType = incidents.reduce<Record<string, number>>((acc, event) => { const key = String(event.payload?.type ?? "Autre"); acc[key] = (acc[key] ?? 0) + 1; return acc; }, {});
  return (
    <Card title={tx("Activité")} actions={<select className={`${inputClass} w-auto`} value={days} onChange={(e) => setDays(Number(e.target.value))}><option value={7}>{tx("7 jours")}</option><option value={30}>{tx("30 jours")}</option><option value={90}>{tx("90 jours")}</option></select>}>
      <div className="grid gap-3 sm:grid-cols-4">
        <Stat label={tx("Séances réalisées")} value={completed} /><Stat label={tx("Patients dialysés")} value={patients} />
        <Stat label={tx("Incidents déclarés")} value={incidents.length} /><Stat label={tx("Incidents / séance")} value={completed ? (incidents.length / completed).toFixed(2) : "—"} />
      </div>
      {Object.keys(byType).length > 0 && <ul className="mt-3 text-sm">{Object.entries(byType).map(([type, count]) => <li key={type}>{txn(type)} : {txn(count)}</li>)}</ul>}
    </Card>
  );
}
