import { useCallback, useEffect, useMemo, useState } from "react";
import PageMeta from "../../components/common/PageMeta";
import { fetchEpisode, fetchResources, fetchUnitHistory, patientName, recordCareEvent, type CareEpisode, type CareEvent, type CareResource, type EpisodeDetail } from "../../api/careWorkflow";
import { fetchUnitEvents } from "../Unites/maternite/maternityApi";
import { isQueued } from "../../offline/offlineQueue";
import { ResourcesBoard } from "../Unites/ResourcesBoard";
import { Badge, Button, Card, Empty, Field, inputClass, Stat } from "../Unites/ui";
import {
  CaseList, CaseRow, correctEvent, FormDialog, hhmm, latest, NoUnit, num, recordOn, SpecialtyShell, TimeChart, timeLabel, useForm, useTab, useUnitsOfKind, writableRole,
  type FieldDef, type Marker, type Series, type UnitEpisode,
} from "../Specialites/shared";
import { tr, tx, txn } from "../../i18n";

const TABS = [
  { id: "dashboard", label: "Tableau de bord" }, { id: "preop", label: "Consultations préanesthésiques" }, { id: "program", label: "Programme opératoire" },
  { id: "prep", label: "Préparation" }, { id: "live", label: "Anesthésies en cours" }, { id: "sspi", label: "Salle de réveil (SSPI)" },
  { id: "pain", label: "Douleur" }, { id: "equipment", label: "Équipements & consommables" }, { id: "records", label: "Dossiers anesthésiques" },
  { id: "stats", label: "Statistiques" },
] as const;

const yesNo = ["Oui", "Non"];
const PREOP_FIELDS: FieldDef[] = [
  { key: "history", label: "Antécédents médicaux et chirurgicaux", long: true }, { key: "allergies", label: "Allergies", required: true },
  { key: "treatments", label: "Traitements en cours", long: true }, { key: "previousAnesthesia", label: "Anesthésies antérieures et complications", long: true },
  { key: "mallampati", label: "Mallampati", options: ["I", "II", "III", "IV"] }, { key: "mouthOpening", label: "Ouverture de bouche", options: ["> 3 cm", "≤ 3 cm"] },
  { key: "difficultAirway", label: "Intubation difficile prévisible", options: yesNo }, { key: "cardio", label: "État cardiovasculaire" }, { key: "respiratory", label: "État respiratoire" },
  { key: "asa", label: "Classe ASA", options: ["ASA 1", "ASA 2", "ASA 3", "ASA 4", "ASA 5", "ASA 6"], required: true },
  { key: "technique", label: "Technique prévue", options: ["Anesthésie générale", "Rachianesthésie", "Péridurale", "Bloc périphérique", "Sédation", "Locale + sédation"], required: true },
  { key: "fasting", label: "Consigne de jeûne" }, { key: "risks", label: "Risques identifiés et conduite à tenir", long: true },
];
const CHECKLIST_ITEMS = ["Identité vérifiée", "Dossier complet", "Consentement signé", "Jeûne respecté", "Voie veineuse posée", "Matériel d’intubation testé", "Aspiration fonctionnelle", "Machine d’anesthésie vérifiée", "Médicaments préparés et étiquetés", "Allergies vérifiées"];
const CHECKLIST_FIELDS: FieldDef[] = [{ key: "checks", label: "Vérifications de sécurité", type: "checklist", items: CHECKLIST_ITEMS, required: true }, { key: "notes", label: "Remarques", long: true }];
const DRUG_FIELDS: FieldDef[] = [
  { key: "drug", label: "Médicament", required: true }, { key: "dose", label: "Dose", required: true }, { key: "unit", label: "Unité", options: ["mg", "µg", "UI", "ml", "g"] },
  { key: "route", label: "Voie", options: ["IV", "IM", "SC", "Inhalée", "Intrathécale", "Péridurale"] }, { key: "time", label: "Heure", type: "time", hint: "Vide = maintenant" },
];
const FLUID_FIELDS: FieldDef[] = [
  { key: "direction", label: "Sens", options: ["Apport", "Perte"], required: true }, { key: "kind", label: "Nature", options: ["Cristalloïde", "Colloïde", "Sang / produits sanguins", "Saignement estimé", "Diurèse", "Autre"], required: true },
  { key: "volume", label: "Volume (ml)", type: "number", required: true }, { key: "time", label: "Heure", type: "time", hint: "Vide = maintenant" },
];
const EVENT_FIELDS: FieldDef[] = [
  { key: "kind", label: "Événement", options: ["Induction", "Intubation", "Ponction rachidienne", "Incision", "Fin de chirurgie", "Extubation", "Fin d’anesthésie", "Incident"], required: true },
  { key: "severity", label: "Gravité (incident)", options: ["Mineure", "Modérée", "Grave"] }, { key: "details", label: "Détails et conduite tenue", long: true }, { key: "time", label: "Heure", type: "time", hint: "Vide = maintenant" },
];
const SSPI_FIELDS: FieldDef[] = [
  { key: "activity", label: "Motricité (Aldrete)", options: ["2 — 4 membres", "1 — 2 membres", "0 — aucun"], required: true },
  { key: "respiration", label: "Respiration", options: ["2 — tousse, respire profondément", "1 — dyspnée", "0 — apnée"], required: true },
  { key: "circulation", label: "Circulation (PA vs avant)", options: ["2 — ± 20 %", "1 — ± 20 à 50 %", "0 — > 50 %"], required: true },
  { key: "consciousness", label: "Conscience", options: ["2 — réveillé", "1 — réveillable", "0 — ne répond pas"], required: true },
  { key: "saturation", label: "Saturation", options: ["2 — > 92 % à l’air", "1 — O₂ nécessaire", "0 — < 90 % sous O₂"], required: true },
  { key: "spo2", label: "SpO₂ (%)", type: "number" }, { key: "sbp", label: "PA systolique", type: "number" }, { key: "hr", label: "FC", type: "number" },
  { key: "pain", label: "Douleur (EVA 0-10)", type: "number" }, { key: "nausea", label: "Nausées / vomissements", options: ["Non", "Oui"] }, { key: "notes", label: "Complications / observations", long: true },
];
const PAIN_FIELDS: FieldDef[] = [
  { key: "score", label: "Douleur (EVA 0-10)", type: "number", required: true }, { key: "site", label: "Localisation" },
  { key: "treatment", label: "Traitement administré (selon prescription)" }, { key: "reassessIn", label: "Réévaluer dans (min)", options: ["15", "30", "60", "120"] }, { key: "notes", label: "Observations", long: true },
];
const REPORT_FIELDS: FieldDef[] = [
  { key: "summary", label: "Compte rendu d’anesthésie", long: true, required: true }, { key: "complications", label: "Complications", long: true }, { key: "handover", label: "Transmissions à l’équipe du service", long: true, required: true },
];

const aldrete = (payload: Record<string, unknown> | null | undefined) => ["activity", "respiration", "circulation", "consciousness", "saturation"].reduce((sum, key) => sum + (num(String(payload?.[key] ?? "").slice(0, 1)) ?? 0), 0);
const STAGES_PRE = ["SCHEDULED", "PREOP"];
const STAGES_LIVE = ["IN_ROOM", "ANESTHESIA", "INCISION", "CLOSURE"];
const STAGES_SSPI = ["OUT_OF_ROOM", "RECOVERY"];
const stageOf = (episode: UnitEpisode) => String(latest(episode, "SURGERY_STEP")?.payload?.stage ?? episode.stage ?? "SCHEDULED");
const scheduleOf = (episode: UnitEpisode) => (latest(episode, "SURGERY_SCHEDULED")?.payload ?? {}) as { start?: string; durationMinutes?: number; room?: string; procedure?: string; surgeon?: string };
const atTime = (hhmmValue?: string) => {
  if (!hhmmValue) return new Date().toISOString();
  const [hours, minutes] = hhmmValue.split(":").map(Number);
  const date = new Date();
  date.setHours(hours, minutes, 0, 0);
  if (date.getTime() > Date.now() + 60_000) date.setDate(date.getDate() - 1);
  return date.toISOString();
};

type FormState = { title: string; fields: FieldDef[]; type: string; episode: UnitEpisode; extra?: Record<string, unknown>; timed?: boolean; then?: () => Promise<void> };

/**
 * The anesthesiologist's space, over the surgical units they belong to. The
 * anesthesia record lives on the same intervention as the operative record
 * (shared episode) but in its own events: linked, never merged.
 */
export default function EspaceAnesthesie() {
  const { works, episodes, error, reload } = useUnitsOfKind("SURGERY");
  const [tab, setTab] = useTab(TABS, "dashboard");
  const [form, setForm] = useForm<FormState>("ANESTHESIA_RECORD");
  const [notice, setNotice] = useState<string | null>(null);
  const [selected, setSelected] = useState<string>("");

  const pre = episodes.filter((episode) => STAGES_PRE.includes(stageOf(episode)));
  const live = episodes.filter((episode) => STAGES_LIVE.includes(stageOf(episode)));
  const sspi = episodes.filter((episode) => STAGES_SSPI.includes(stageOf(episode)));
  const noConsult = pre.filter((episode) => !latest(episode, "ANESTHESIA_PREOP_CONSULT"));
  const noChecklist = episodes.filter((episode) => stageOf(episode) === "IN_ROOM" && !latest(episode, "ANESTHESIA_CHECKLIST"));

  const submit = async (values: Record<string, string>) => {
    if (!form) return;
    try {
      const occurredAt = form.timed ? atTime(values.time) : undefined;
      if (occurredAt) {
        const saved = await recordCareEvent({ careUnitId: form.episode.unitId, episodeId: form.episode.id, type: form.type, summary: Object.entries(values).filter(([key]) => key !== "time").map(([, value]) => value).join(" · ") || form.title, payload: { ...values, ...form.extra }, occurredAt }, form.title);
        setNotice(isQueued(saved) ? "Hors ligne : saisie gardée, envoyée au retour du réseau." : `${form.title.split(" — ")[0]} enregistré(e).`);
      } else {
        setNotice(await recordOn({ unitId: form.episode.unitId, episodeId: form.episode.id }, form.type, form.title.split(" — ")[0], form.fields, values, form.extra, "ANESTHESIA_RECORD"));
      }
      await form.then?.();
      setForm(null);
      void reload();
    } catch { /* reported globally */ }
  };
  const step = async (episode: UnitEpisode, stage: string, label: string) => {
    try { await recordCareEvent({ careUnitId: episode.unitId, episodeId: episode.id, type: "SURGERY_STEP", summary: label, payload: { stage } }, `${label} · ${patientName(episode.patient)}`); void reload(); } catch { /* reported globally */ }
  };
  const open = (episode: UnitEpisode, title: string, fields: FieldDef[], type: string, extra?: Partial<FormState>) => setForm({ title: `${title} — ${patientName(episode.patient)}`, fields, type, episode, ...extra });

  if (works && !works.length) return <section className="p-6"><PageMeta title={tx("Anesthésie | Aulia Care")} description={tx("Espace anesthésie")} /><NoUnit kindLabel="Chirurgie / bloc opératoire" /></section>;
  const planned = (episode: UnitEpisode) => { const s = scheduleOf(episode); return [s.procedure, s.start ? timeLabel(s.start) : null, s.room, s.surgeon ? `Dr ${s.surgeon}` : null].filter(Boolean).join(" · "); };
  const consult = (episode: UnitEpisode) => latest(episode, "ANESTHESIA_PREOP_CONSULT")?.payload ?? null;

  let content: React.ReactNode = null;
  switch (tab) {
    case "dashboard":
      content = (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3 xl:grid-cols-5">
            <Stat label={tx("En attente (programmés)")} value={pre.length} /><Stat label={tx("Sans consultation préanesthésique")} value={noConsult.length} tone={noConsult.length ? "amber" : undefined} />
            <Stat label={tx("Sous anesthésie")} value={live.length} /><Stat label={tx("En salle de réveil")} value={sspi.length} /><Stat label={tx("Checklist manquante en salle")} value={noChecklist.length} tone={noChecklist.length ? "red" : undefined} />
          </div>
          <CaseList title={tx("À traiter maintenant")} episodes={[...noChecklist, ...noConsult]} empty="Rien en attente : consultations et checklists sont à jour." render={(episode) => (
            <CaseRow key={episode.id} episode={episode} subtitle={`${!latest(episode, "ANESTHESIA_PREOP_CONSULT") ? "Consultation préanesthésique à faire" : "Checklist préanesthésique à faire"} · ${planned(episode)}`}
              actions={!latest(episode, "ANESTHESIA_PREOP_CONSULT") ? <Button small onClick={() => open(episode, "Consultation préanesthésique", PREOP_FIELDS, "ANESTHESIA_PREOP_CONSULT")}>{tx("Consulter")}</Button> : <Button small onClick={() => open(episode, "Checklist préanesthésique", CHECKLIST_FIELDS, "ANESTHESIA_CHECKLIST")}>{tx("Checklist")}</Button>} />
          )} />
          <CaseList title={tx("Sous anesthésie")} episodes={live} empty="Aucun patient sous anesthésie." render={(episode) => <CaseRow key={episode.id} episode={episode} subtitle={txn(planned(episode))} actions={<Button small onClick={() => { setSelected(episode.id); setTab("live"); }}>{tx("Feuille")}</Button>} />} />
        </div>
      );
      break;
    case "preop":
      content = <CaseList title={tx("Patients à évaluer avant l’intervention")} episodes={pre} empty="Aucune intervention programmée." render={(episode) => {
        const done = consult(episode);
        return <CaseRow key={episode.id} episode={episode} subtitle={<>{txn(planned(episode))}{done && <> · <Badge tone="green">{txn(String(done.asa))}</Badge> {txn(String(done.technique ?? ""))}{done.difficultAirway === "Oui" && <Badge tone="red">{tx("Intubation difficile")}</Badge>}</>}</>}
          actions={writableRole(episode.unitRole) && <Button small tone={done ? "secondary" : "primary"} onClick={() => open(episode, done ? "Nouvelle consultation préanesthésique" : "Consultation préanesthésique", PREOP_FIELDS, "ANESTHESIA_PREOP_CONSULT", { extra: undefined })}>{done ? tx("Réviser") : tx("Consulter")}</Button>} />;
      }} />;
      break;
    case "program":
      content = <ProgramTab episodes={episodes} consult={consult} />;
      break;
    case "prep":
      content = <CaseList title={tx("Préparation anesthésique")} episodes={episodes.filter((episode) => [...STAGES_PRE, "IN_ROOM"].includes(stageOf(episode)))} empty="Aucun patient à préparer." render={(episode) => {
        const checklist = latest(episode, "ANESTHESIA_CHECKLIST");
        const complete = String(checklist?.payload?.checks ?? "").split("|").filter(Boolean).length === CHECKLIST_ITEMS.length;
        return <CaseRow key={episode.id} episode={episode} subtitle={<>{txn(planned(episode))} · {checklist ? (complete ? <Badge tone="green">{tx("Checklist complète")}</Badge> : <Badge tone="amber">{tx("Checklist incomplète")}</Badge>) : tx("Checklist non faite")} {!consult(episode) && <Badge tone="red">{tx("Pas de consultation")}</Badge>}</>}
          actions={writableRole(episode.unitRole) && <>
            <Button small tone="secondary" onClick={() => open(episode, "Checklist préanesthésique", CHECKLIST_FIELDS, "ANESTHESIA_CHECKLIST")}>{tx("Checklist")}</Button>
            {stageOf(episode) === "IN_ROOM" && complete && <Button small onClick={() => void step(episode, "ANESTHESIA", "Début d’anesthésie")}>{tx("→ Début d’anesthésie")}</Button>}
          </>} />;
      }} />;
      break;
    case "live":
      content = <LiveTab cases={live} selected={selected} setSelected={setSelected} notice={notice} onForm={(episode, kind) => {
        if (kind === "drug") open(episode, "Médicament administré", DRUG_FIELDS, "ANESTHESIA_DRUG", { timed: true });
        if (kind === "fluid") open(episode, "Apport ou perte", FLUID_FIELDS, "ANESTHESIA_FLUID", { timed: true });
        if (kind === "event") open(episode, "Événement", EVENT_FIELDS, "ANESTHESIA_EVENT", { timed: true });
      }} onStep={step} />;
      break;
    case "sspi":
      content = <CaseList title={tx("Salle de surveillance post-interventionnelle")} episodes={sspi} empty="Aucun patient en salle de réveil." render={(episode) => <SspiRow key={episode.id} episode={episode} onWatch={() => open(episode, "Surveillance SSPI", SSPI_FIELDS, "SSPI_WATCH")}
        onDischarge={(score) => open(episode, "Sortie de SSPI", [{ key: "criteria", label: "Critères vérifiés", type: "checklist", required: true, items: ["Score d’Aldrete ≥ 9", "Douleur ≤ 3 ou traitée", "Pas de nausées", "Constantes stables", "Pas de saignement anormal"] }, { key: "destination", label: "Vers", options: ["Service d’hospitalisation", "Soins intensifs", "Ambulatoire (domicile)"], required: true }, { key: "notes", label: "Consignes", long: true }, ...(score < 9 ? [{ key: "overrideReason", label: `Aldrete ${score} < 9 : motif de la sortie (réanimation, décision médicale)`, long: true, required: true }] : [])],
          "SSPI_DISCHARGE", { extra: { aldrete: score }, then: async () => step(episode, "POSTOP", "Suites opératoires") })} onStep={step} />} />;
      break;
    case "pain":
      content = <CaseList title={tx("Douleur postopératoire")} episodes={episodes.filter((episode) => [...STAGES_SSPI, "POSTOP"].includes(stageOf(episode)))} empty="Aucun patient en suites opératoires." render={(episode) => <CaseRow key={episode.id} episode={episode} subtitle={txn(planned(episode))}
        actions={writableRole(episode.unitRole) && <Button small onClick={() => open(episode, "Évaluation de la douleur", PAIN_FIELDS, "PAIN_ASSESSMENT")}>{tx("Évaluer")}</Button>} />} />;
      break;
    case "equipment":
      content = <EquipmentTab unitIds={(works ?? []).map((work) => ({ id: work.unit.id, name: work.unit.name, role: work.unitRole }))} />;
      break;
    case "records":
      content = <RecordsTab units={(works ?? []).map((work) => ({ id: work.unit.id, name: work.unit.name }))} onReport={(episode) => open(episode, "Compte rendu d’anesthésie", REPORT_FIELDS, "ANESTHESIA_REPORT")} />;
      break;
    case "stats":
      content = <StatsTab units={(works ?? []).map((work) => work.unit.id)} />;
      break;
  }

  return (
    <SpecialtyShell title={tx("Anesthésie")} subtitle={tx("Consultation préanesthésique, feuille d’anesthésie chronologique, salle de réveil et douleur. Le dossier anesthésique est lié au dossier opératoire de la même intervention, sans être confondu avec lui.")}
      tabs={TABS.map((item) => ({ ...item, count: item.id === "preop" ? noConsult.length : item.id === "prep" ? noChecklist.length : item.id === "sspi" ? sspi.length : undefined }))} tab={tab} setTab={setTab}>
      <PageMeta title={tx("Anesthésie | Aulia Care")} description={tx("Espace anesthésie")} />
      {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{txn(error)}</p>}
      {notice && tab !== "live" && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{txn(notice)}</p>}
      {txn(content)}
      {form && <FormDialog title={txn(form.title)} fields={form.fields} onClose={() => setForm(null)} onSubmit={submit}
        note={form.type === "ANESTHESIA_CHECKLIST" ? tx("Le début d’anesthésie n’est proposé qu’une fois toutes les vérifications cochées.") : form.type === "SSPI_DISCHARGE" ? tx("La sortie est une décision médicale ; elle passe le patient en suites opératoires.") : undefined} />}
    </SpecialtyShell>
  );
}

function ProgramTab({ episodes, consult }: { episodes: UnitEpisode[]; consult: (episode: UnitEpisode) => Record<string, unknown> | null }) {
  const sorted = [...episodes].sort((a, b) => String(scheduleOf(a).start ?? a.createdAt).localeCompare(String(scheduleOf(b).start ?? b.createdAt)));
  return (
    <Card title={tx("Programme opératoire")}>
      {!sorted.length ? <Empty>{tx("Aucune intervention.")}</Empty> : (
        <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm">
          <thead className="text-xs uppercase text-slate-500"><tr><th className="py-2">{tx("Heure")}</th><th>{tx("Patient")}</th><th>{tx("Intervention")}</th><th>{tx("Chirurgien")}</th><th>{tx("Salle")}</th><th>{tx("Technique prévue")}</th><th>{tx("ASA")}</th><th>{tx("Étape")}</th></tr></thead>
          <tbody>{sorted.map((episode) => {
            const s = scheduleOf(episode);
            const c = consult(episode);
            return <tr key={episode.id} className="border-t border-slate-100 dark:border-slate-800">
              <td className="py-1.5">{s.start ? txn(timeLabel(s.start)) : "—"}</td><td className="font-semibold">{txn(patientName(episode.patient))}</td><td>{txn(s.procedure) ?? txn(episode.reason) ?? "—"}</td><td>{txn(s.surgeon) ?? "—"}</td><td>{txn(s.room) ?? "—"}</td>
              <td>{c ? txn(String(c.technique ?? "—")) : <Badge tone="amber">{tx("à évaluer")}</Badge>}</td><td>{c ? txn(String(c.asa ?? "—")) : "—"}</td><td>{txn(stageOf(episode))}</td>
            </tr>;
          })}</tbody>
        </table></div>
      )}
      <p className="mt-2 text-xs text-slate-500">{tx("La programmation se fait dans l’unité de chirurgie ; ce tableau en est la vue anesthésique. Disponibilité des machines : onglet « Équipements ».")}</p>
    </Card>
  );
}

const VITAL_FIELDS: Array<{ key: string; label: string; color: string; min: number; max: number }> = [
  { key: "hr", label: "FC", color: "#e11d48", min: 20, max: 250 }, { key: "sbp", label: "PAS", color: "#2563eb", min: 30, max: 260 }, { key: "dbp", label: "PAD", color: "#60a5fa", min: 15, max: 160 },
  { key: "spo2", label: "SpO₂", color: "#0d9488", min: 50, max: 100 }, { key: "rr", label: "FR", color: "#ca8a04", min: 0, max: 60 }, { key: "etco2", label: "EtCO₂", color: "#9333ea", min: 0, max: 100 }, { key: "temp", label: "T°", color: "#ea580c", min: 30, max: 43 },
];

/** Chronological anesthesia sheet: vitals, drugs, fluids and events on one time axis. */
function LiveTab({ cases, selected, setSelected, notice, onForm, onStep }: {
  cases: UnitEpisode[]; selected: string; setSelected: (id: string) => void; notice: string | null;
  onForm: (episode: UnitEpisode, kind: "drug" | "fluid" | "event") => void; onStep: (episode: UnitEpisode, stage: string, label: string) => Promise<void>;
}) {
  const episode = cases.find((item) => item.id === selected) ?? cases[0];
  const [detail, setDetail] = useState<EpisodeDetail | null>(null);
  const [row, setRow] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const load = useCallback(() => { if (episode) void fetchEpisode(episode.id).then(setDetail).catch(() => setDetail(null)); }, [episode]);
  useEffect(() => { load(); const timer = window.setInterval(load, 30_000); return () => window.clearInterval(timer); }, [load, notice]);
  const events = useMemo(() => (detail?.events ?? []).filter((event) => event.type.startsWith("ANESTHESIA_") && !event.correctsEventId), [detail]);
  const corrected = useMemo(() => new Map((detail?.events ?? []).filter((event) => event.correctsEventId).map((event) => [event.correctsEventId!, event])), [detail]);
  if (!episode) return <Empty>{tx("Aucun patient sous anesthésie. Le début d’anesthésie se lance depuis l’onglet « Préparation ».")}</Empty>;
  const valueOf = (event: CareEvent) => corrected.get(event.id)?.payload ?? event.payload ?? {};
  const vitals = events.filter((event) => event.type === "ANESTHESIA_VITALS" && !(corrected.get(event.id)?.payload as Record<string, unknown> | undefined)?.retracted);
  const series: Series[] = VITAL_FIELDS.map((field) => ({ key: field.key, label: field.label, color: field.color, points: vitals.map((event) => ({ at: event.occurredAt, value: num(valueOf(event)[field.key]) ?? NaN, corrected: corrected.has(event.id), source: String(valueOf(event).source ?? "MANUAL") })).filter((point) => Number.isFinite(point.value)) }));
  const drugs = events.filter((event) => event.type === "ANESTHESIA_DRUG");
  const fluids = events.filter((event) => event.type === "ANESTHESIA_FLUID");
  const happenings = events.filter((event) => event.type === "ANESTHESIA_EVENT");
  const markers: Marker[] = [
    ...drugs.map((event) => ({ at: event.occurredAt, label: `${String(valueOf(event).drug ?? "")} ${String(valueOf(event).dose ?? "")}${String(valueOf(event).unit ?? "")}`, tone: "drug" as const })),
    ...happenings.map((event) => ({ at: event.occurredAt, label: String(valueOf(event).kind ?? event.summary), tone: valueOf(event).kind === "Incident" ? "alert" as const : "event" as const })),
  ];
  const sum = (direction: string) => fluids.filter((event) => valueOf(event).direction === direction).reduce((total, event) => total + (num(valueOf(event).volume) ?? 0), 0);
  const out = VITAL_FIELDS.filter((field) => row[field.key] && ((num(row[field.key]) ?? field.min) < field.min || (num(row[field.key]) ?? field.max) > field.max));
  const saveVitals = async () => {
    setBusy(true);
    try {
      const values = Object.fromEntries(Object.entries(row).filter(([, value]) => value.trim()));
      await recordCareEvent({ careUnitId: episode.unitId, episodeId: episode.id, type: "ANESTHESIA_VITALS", summary: VITAL_FIELDS.filter((field) => values[field.key]).map((field) => `${field.label} ${values[field.key]}`).join(" · "), payload: { ...values, source: "MANUAL" } }, "Constantes per-opératoires");
      setRow({}); setMessage("Relevé ajouté à la feuille."); load();
    } catch { /* reported globally */ } finally { setBusy(false); }
  };
  const correct = async (event: CareEvent) => {
    const reason = window.prompt(tx("Motif de la correction (obligatoire, conservé avec la valeur d’origine) :"));
    if (!reason?.trim()) return;
    const replacement = window.prompt(tx("Nouvelle saisie au format « FC=72; PAS=120 » (vide = annuler la valeur) :")) ?? "";
    const payload = replacement.trim() ? Object.fromEntries(replacement.split(";").map((part) => part.split("=").map((piece) => piece.trim())).map(([label, value]) => [VITAL_FIELDS.find((field) => field.label.toLowerCase() === String(label).toLowerCase())?.key ?? label, value])) : undefined;
    try { await correctEvent(event, reason.trim(), payload ? { ...(event.payload ?? {}), ...payload, source: "CORRECTED" } : undefined); setMessage("Correction enregistrée et tracée."); load(); } catch { /* reported globally */ }
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <select className={`${inputClass} w-auto`} value={episode.id} onChange={(e) => setSelected(e.target.value)}>{cases.map((item) => <option key={item.id} value={item.id}>{txn(patientName(item.patient))} · {txn(scheduleOf(item).procedure) ?? txn(item.reason) ?? ""}</option>)}</select>
        <Button small tone="secondary" onClick={() => onForm(episode, "drug")}>{tx("+ Médicament")}</Button>
        <Button small tone="secondary" onClick={() => onForm(episode, "fluid")}>{tx("+ Apport / perte")}</Button>
        <Button small tone="secondary" onClick={() => onForm(episode, "event")}>{tx("+ Événement")}</Button>
        {stageOf(episode) !== "IN_ROOM" && <Button small tone="danger" onClick={() => void onStep(episode, "OUT_OF_ROOM", "Sortie de salle")}>{tx("Sortie de salle → SSPI")}</Button>}
      </div>
      {(message || notice) && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{txn(message) ?? txn(notice)}</p>}
      <Card title={tr("Feuille d’anesthésie — {0}", patientName(episode.patient))}>
        <TimeChart series={series} markers={markers} />
        <div className="mt-3 grid gap-2 sm:grid-cols-4 xl:grid-cols-8">
          {VITAL_FIELDS.map((field) => <Field key={field.key} label={txn(field.label)}><input className={inputClass} inputMode="decimal" value={row[field.key] ?? ""} onChange={(e) => setRow({ ...row, [field.key]: e.target.value })} onKeyDown={(e) => { if (e.key === "Enter" && Object.values(row).some(Boolean) && !out.length) void saveVitals(); }} /></Field>)}
          <div className="flex items-end"><Button disabled={busy || !Object.values(row).some(Boolean) || out.length > 0} onClick={() => void saveVitals()}>{tx("Ajouter (Entrée)")}</Button></div>
        </div>
        {out.length > 0 && <p className="mt-1 text-xs text-amber-700">{tx("Valeur hors limites plausibles :")} {txn(out.map((field) => field.label).join(", "))}.</p>}
        <p className="mt-1 text-xs text-slate-500">{tx("Saisie manuelle ici ; les moniteurs compatibles alimentent la même feuille (Connected Care). Une valeur ne s’efface pas : elle se corrige avec un motif, l’origine reste visible.")}</p>
      </Card>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title={tr("Médicaments ({0})", drugs.length)}>{drugs.length ? <ul className="space-y-1 text-sm">{drugs.map((event) => <li key={event.id}>{txn(hhmm(event.occurredAt))} · <strong>{txn(String(valueOf(event).drug ?? ""))}</strong> {txn(String(valueOf(event).dose ?? ""))}{txn(String(valueOf(event).unit ?? ""))} {txn(String(valueOf(event).route ?? ""))}</li>)}</ul> : <Empty>{tx("Aucun.")}</Empty>}</Card>
        <Card title={tx("Bilan entrées / sorties")}><p className="text-sm">{tx("Apports :")} <strong>{txn(sum("Apport"))} {tx("ml")}</strong></p><p className="text-sm">{tx("Pertes :")} <strong>{txn(sum("Perte"))} {tx("ml")}</strong></p><p className="text-sm">{tx("Bilan :")} <strong>{sum("Apport") - sum("Perte")} {tx("ml")}</strong></p></Card>
        <Card title={tr("Événements ({0})", happenings.length)}>{happenings.length ? <ul className="space-y-1 text-sm">{happenings.map((event) => <li key={event.id} className={valueOf(event).kind === "Incident" ? "text-rose-700" : ""}>{txn(hhmm(event.occurredAt))} · {txn(event.summary)}</li>)}</ul> : <Empty>{tx("Aucun.")}</Empty>}</Card>
      </div>
      <Card title={tx("Relevés (corriger une valeur)")}>
        {vitals.length ? <ul className="max-h-60 space-y-1 overflow-y-auto text-sm">{[...vitals].reverse().map((event) => <li key={event.id} className="flex items-center justify-between gap-2"><span>{txn(hhmm(event.occurredAt))} · {txn(VITAL_FIELDS.filter((field) => valueOf(event)[field.key]).map((field) => `${field.label} ${String(valueOf(event)[field.key])}`).join(" · "))} {corrected.has(event.id) && <Badge tone="amber">{tx("corrigé :")} {txn(corrected.get(event.id)?.correctionReason)}</Badge>} {valueOf(event).source === "MONITOR" && <Badge tone="teal">{tx("moniteur")}</Badge>}</span><Button small tone="ghost" onClick={() => void correct(event)}>{tx("Corriger")}</Button></li>)}</ul> : <Empty>{tx("Aucun relevé.")}</Empty>}
      </Card>
    </div>
  );
}

function SspiRow({ episode, onWatch, onDischarge, onStep }: { episode: UnitEpisode; onWatch: () => void; onDischarge: (score: number) => void; onStep: (episode: UnitEpisode, stage: string, label: string) => Promise<void> }) {
  const [last, setLast] = useState<CareEvent | null>(null);
  useEffect(() => { void fetchEpisode(episode.id).then((detail) => setLast([...detail.events].reverse().find((event) => event.type === "SSPI_WATCH") ?? null)).catch(() => undefined); }, [episode.id, episode.version]);
  const score = last ? aldrete(last.payload) : null;
  const ready = score !== null && score >= 9 && (num(last?.payload?.pain) ?? 0) <= 3 && last?.payload?.nausea !== "Oui";
  return <CaseRow episode={episode} subtitle={<>{stageOf(episode) === "OUT_OF_ROOM" ? tx("Arrivée en SSPI à confirmer") : tx("En surveillance")} · {last ? <>{tx("Aldrete")} <strong>{txn(score)}/10</strong> {tx("à")} {txn(hhmm(last.occurredAt))}{tx(", douleur")} {txn(String(last.payload?.pain ?? "—"))}{ready ? <Badge tone="green">{tx("critères de sortie réunis")}</Badge> : null}</> : tx("aucune surveillance")}</>}
    actions={<>
      {stageOf(episode) === "OUT_OF_ROOM" && <Button small tone="secondary" onClick={() => void onStep(episode, "RECOVERY", "Salle de réveil")}>{tx("Arrivée SSPI")}</Button>}
      <Button small tone="secondary" onClick={onWatch}>{tx("Surveillance")}</Button>
      {stageOf(episode) === "RECOVERY" && <Button small disabled={!ready} onClick={() => onDischarge(score ?? 0)}>{tx("Sortie de SSPI")}</Button>}{stageOf(episode) === "RECOVERY" && !ready && <Button small tone="secondary" onClick={() => onDischarge(score ?? 0)}>{tx("Sortie motivée (réanimation…)")}</Button>}
    </>} />;
}

function EquipmentTab({ unitIds }: { unitIds: Array<{ id: string; name: string; role: UnitEpisode["unitRole"] }> }) {
  const [resources, setResources] = useState<Record<string, CareResource[]>>({});
  const load = useCallback(() => { for (const unit of unitIds) void fetchResources(unit.id).then((rows) => setResources((current) => ({ ...current, [unit.id]: rows }))).catch(() => undefined); }, [unitIds]);
  useEffect(() => { load(); }, [load]);
  return <div className="space-y-4">{unitIds.map((unit) => <ResourcesBoard key={unit.id} unitId={unit.id} kind="MACHINE" title={tr("Machines d’anesthésie, moniteurs, respirateurs — {0}", unit.name)} resources={resources[unit.id] ?? []} role={unit.role} reload={load}
    detailFields={[{ key: "model", label: "Modèle" }, { key: "serial", label: "N° de série" }, { key: "lastCheck", label: "Dernier contrôle" }, { key: "nextMaintenance", label: "Prochaine maintenance" }, { key: "expiry", label: "Péremption (consommables)" }]} />)}
    <Card title={tx("Moniteurs reliés (Connected Care)")}>
      <p className="text-sm text-slate-600 dark:text-slate-300">{tx("Un moniteur compatible envoie ses mesures à la passerelle Connected Care avec l’identifiant ci-dessous ; elles s’inscrivent sur la feuille d’anesthésie du patient auquel la machine est affectée, marquées « moniteur », et restent corrigeables avec un motif.")}</p>
      <ul className="mt-2 space-y-1 text-xs">{Object.values(resources).flat().filter((item) => item.kind === "MACHINE").map((item) => <li key={item.id}><strong>{txn(item.code)}</strong> · {txn(item.label)} · <code className="rounded bg-slate-100 px-1 dark:bg-slate-800">{item.id}</code></li>)}</ul>
    </Card>
    <p className="text-xs text-slate-500">{tx("Les consommables utilisés pendant l’intervention se tracent dans le dossier opératoire (onglet Matériel de l’unité de chirurgie).")}</p></div>;
}

function RecordsTab({ units, onReport }: { units: Array<{ id: string; name: string }>; onReport: (episode: UnitEpisode) => void }) {
  const [history, setHistory] = useState<UnitEpisode[]>([]);
  const [open, setOpen] = useState<EpisodeDetail | null>(null);
  useEffect(() => { void Promise.all(units.map((unit) => fetchUnitHistory(unit.id, 90).then((rows) => rows.map((row: CareEpisode) => ({ ...row, unitId: unit.id, unitName: unit.name, unitRole: "MEMBER" as const }))))).then((rows) => setHistory(rows.flat())).catch(() => undefined); }, [units]);
  const anesthesia = (open?.events ?? []).filter((event) => event.type.startsWith("ANESTHESIA_") || event.type.startsWith("SSPI_") || event.type === "PAIN_ASSESSMENT");
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <CaseList title={tx("Interventions des 90 derniers jours")} episodes={history} empty="Aucune intervention terminée." render={(episode) => <CaseRow key={episode.id} episode={episode} subtitle={txn(timeLabel(episode.endedAt ?? episode.createdAt))} onOpen={() => void fetchEpisode(episode.id).then(setOpen)} actions={<Button small tone="secondary" onClick={() => onReport(episode)}>{tx("Compte rendu")}</Button>} />} />
      <Card title={open ? tr("Dossier anesthésique — {0}", patientName(open.patient)) : tx("Dossier anesthésique")}>
        {!open ? <Empty>{tx("Choisissez une intervention.")}</Empty> : anesthesia.length ? <ol className="space-y-1 text-sm">{anesthesia.map((event) => <li key={event.id} className="rounded-lg border border-slate-100 p-2 dark:border-slate-800"><span className="text-xs text-slate-500">{txn(timeLabel(event.occurredAt))} · {txn(event.type.replace(/_/g, " ").toLowerCase())}</span><br />{txn(event.summary)}</li>)}</ol> : <Empty>{tx("Aucune donnée anesthésique pour cette intervention.")}</Empty>}
        <p className="mt-2 text-xs text-slate-500">{tx("Le dossier opératoire de la même intervention reste dans l’unité de chirurgie : les deux sont liés par l’intervention, jamais fusionnés.")}</p>
      </Card>
    </div>
  );
}

function StatsTab({ units }: { units: string[] }) {
  const [days, setDays] = useState(90);
  const [events, setEvents] = useState<CareEvent[]>([]);
  useEffect(() => {
    const from = new Date(Date.now() - days * 86_400_000).toISOString();
    void Promise.all(units.map((unitId) => fetchUnitEvents(unitId, { types: ["ANESTHESIA_PREOP_CONSULT", "ANESTHESIA_EVENT", "SSPI_DISCHARGE", "SSPI_WATCH"], from }))).then((rows) => setEvents(rows.flat())).catch(() => setEvents([]));
  }, [units, days]);
  const count = (type: string) => events.filter((event) => event.type === type).length;
  const by = (type: string, key: string) => Object.entries(events.filter((event) => event.type === type).reduce<Record<string, number>>((acc, event) => { const value = String(event.payload?.[key] ?? "Non précisé"); acc[value] = (acc[value] ?? 0) + 1; return acc; }, {})).sort((a, b) => b[1] - a[1]);
  const incidents = events.filter((event) => event.type === "ANESTHESIA_EVENT" && event.payload?.kind === "Incident");
  return (
    <div className="space-y-4">
      <Field label={tx("Période")}><select className={`${inputClass} w-auto`} value={days} onChange={(e) => setDays(Number(e.target.value))}>{[30, 90, 180, 365].map((value) => <option key={value} value={value}>{txn(value)} {tx("jours")}</option>)}</select></Field>
      <div className="grid gap-3 sm:grid-cols-4"><Stat label={tx("Consultations préanesthésiques")} value={count("ANESTHESIA_PREOP_CONSULT")} /><Stat label={tx("Sorties de SSPI")} value={count("SSPI_DISCHARGE")} /><Stat label={tx("Incidents per-opératoires")} value={incidents.length} tone={incidents.length ? "amber" : undefined} /><Stat label={tx("Surveillances SSPI")} value={count("SSPI_WATCH")} /></div>
      <div className="grid gap-4 lg:grid-cols-3">
        {[["Techniques prévues", by("ANESTHESIA_PREOP_CONSULT", "technique")], ["Classes ASA", by("ANESTHESIA_PREOP_CONSULT", "asa")], ["Gravité des incidents", Object.entries(incidents.reduce<Record<string, number>>((acc, event) => { const value = String(event.payload?.severity ?? "Non précisée"); acc[value] = (acc[value] ?? 0) + 1; return acc; }, {}))]].map(([title, rows]) => (
          <Card key={String(title)} title={txn(String(title))}>{(rows as Array<[string, number]>).length ? <ul className="space-y-1 text-sm">{(rows as Array<[string, number]>).map(([label, value]) => <li key={label} className="flex justify-between"><span>{txn(label)}</span><strong>{txn(value)}</strong></li>)}</ul> : <Empty>{tx("Aucune donnée.")}</Empty>}</Card>
        ))}
      </div>
    </div>
  );
}
