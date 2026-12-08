import { useEffect, useMemo, useState } from "react";
import PageMeta from "../../components/common/PageMeta";
import { fetchEpisode, fetchUnitHistory, patientName, recordCareEvent, type CareEpisode, type EpisodeDetail } from "../../api/careWorkflow";
import { isQueued } from "../../offline/offlineQueue";
import { AmbulanceModule, MISSION_STEPS, type AmbulanceTab } from "../Unites/ambulance/AmbulanceModule";
import { EpisodeDossier } from "../Unites/shared";
import { Badge, Button, Card, Empty, Field, inputClass, Stat } from "../Unites/ui";
import {
  CaseList, CaseRow, FormDialog, hhmm, NoUnit, recordOn, SpecialtyShell, useForm, useTab, useUnitsOfKind, writableRole,
  type FieldDef, type UnitEpisode,
} from "../Specialites/shared";

const TABS = [
  { id: "missions", label: "Centre de mission" }, { id: "current", label: "Intervention en cours" }, { id: "record", label: "Dossier préhospitalier" },
  { id: "transport", label: "Transport sanitaire" }, { id: "handover", label: "Transmission hospitalière" }, { id: "fleet", label: "Flotte et véhicules" },
  { id: "teams", label: "Équipes et gardes" }, { id: "equipment", label: "Matériel médical" }, { id: "stats", label: "Rapports" },
] as const;

const STEP_LABEL = Object.fromEntries(MISSION_STEPS.map((step) => [step.code, step.label]));
const FIELD_STEPS: Record<string, { next: string; label: string }> = {
  DISPATCHED: { next: "EN_ROUTE", label: "Mission acceptée — départ" }, EN_ROUTE: { next: "ON_SCENE", label: "Arrivée sur les lieux" },
  ON_SCENE: { next: "PATIENT_CONTACT", label: "Prise en charge du patient" }, PATIENT_CONTACT: { next: "TRANSPORT", label: "Départ vers l’établissement" },
  TRANSPORT: { next: "AT_DESTINATION", label: "Arrivée à destination" }, HANDOVER: { next: "AVAILABLE", label: "Fin de mission — équipe disponible" },
};
const ASSESSMENT_FIELDS: FieldDef[] = [
  { key: "circumstances", label: "Circonstances", long: true, required: true }, { key: "history", label: "Antécédents connus, allergies, traitements", long: true },
  { key: "airway", label: "A · Voies aériennes", options: ["Libres", "Menacées", "Obstruées"] }, { key: "breathing", label: "B · Respiration", options: ["Normale", "Détresse", "Arrêt"] },
  { key: "circulation", label: "C · Circulation", options: ["Normale", "Choc", "Hémorragie", "Arrêt"] }, { key: "consciousness", label: "D · Conscience (AVPU)", options: ["Alerte", "Voix", "Douleur", "Aucune réponse"] },
  { key: "injuries", label: "E · Lésions / examen", long: true }, { key: "impression", label: "Impression initiale" },
];
const VITALS_FIELDS: FieldDef[] = [
  { key: "bloodPressure", label: "TA" }, { key: "heartRate", label: "FC", type: "number" }, { key: "respiratoryRate", label: "FR", type: "number" }, { key: "spo2", label: "SpO₂", type: "number" },
  { key: "temperature", label: "T°", type: "number" }, { key: "glycemia", label: "Glycémie (g/L)", type: "number" }, { key: "glasgow", label: "Glasgow", type: "number" }, { key: "pain", label: "Douleur (0-10)", type: "number" },
];
const CARE_FIELDS: FieldDef[] = [
  { key: "care", label: "Soins réalisés", type: "checklist", items: ["Oxygène", "Voie veineuse", "Immobilisation", "Pansement compressif", "Massage cardiaque", "Défibrillation", "Aspiration", "Position latérale de sécurité"] },
  { key: "drugs", label: "Traitements administrés (produit, dose, heure)", long: true }, { key: "evolution", label: "Évolution", long: true },
];
const TRANSPORT_FIELDS: FieldDef[] = [
  { key: "origin", label: "Lieu de prise en charge", required: true }, { key: "destination", label: "Établissement destinataire", required: true }, { key: "route", label: "Itinéraire / remarques" },
  { key: "conditionDuringTransport", label: "État pendant le transport", long: true }, { key: "events", label: "Événements pendant le transport", long: true },
];
const HANDOVER_FIELDS: FieldDef[] = [
  { key: "hospital", label: "Établissement", required: true }, { key: "receivedBy", label: "Professionnel qui reçoit le patient", required: true }, { key: "receivedRole", label: "Fonction", options: ["Médecin", "Infirmier", "Sage-femme", "Autre"] },
  { key: "transferTime", label: "Heure du transfert", type: "time", required: true }, { key: "summary", label: "Transmission (prérempli depuis le dossier préhospitalier)", long: true, required: true },
];

export const missionStage = (episode: CareEpisode) => episode.stage ?? "CALL";
const stepAt = (episode: CareEpisode, code: string) => (episode.events ?? []).find((event) => event.type === "MISSION_STEP" && event.payload?.stage === code)?.occurredAt;

/** Compiles the transmission from what the crew documented: nothing invented. */
function handoverSummary(detail: EpisodeDetail) {
  const events = detail.events.filter((event) => !event.correctsEventId);
  const of = (type: string) => events.filter((event) => event.type === type);
  return [
    `Patient : ${patientName(detail.patient)}. Motif : ${detail.reason ?? "—"}.`,
    ...of("PREHOSPITAL_ASSESSMENT").map((event) => `Bilan initial (${hhmm(event.occurredAt)}) : ${event.summary}`),
    of("VITALS").length ? `Constantes successives : ${of("VITALS").map((event) => `${hhmm(event.occurredAt)} ${event.summary}`).join(" | ")}` : "",
    ...of("PREHOSPITAL_CARE").map((event) => `Soins et traitements (${hhmm(event.occurredAt)}) : ${event.summary}`),
    ...of("TRANSPORT_RECORD").map((event) => `Transport : ${event.summary}`),
  ].filter(Boolean).join("\n");
}

type FormState = { title: string; fields: FieldDef[]; type: string; episode: UnitEpisode; initial?: Record<string, string>; then?: () => Promise<void> };

/**
 * The field crew's space ("Ambulance terrain"): their missions, the
 * prehospital record and the electronic handover to the hospital, which then
 * belongs to the patient's history. Regulation has its own space.
 */
export default function EspaceAmbulance() {
  const { works, episodes, error, reload } = useUnitsOfKind("AMBULANCE");
  const [tab, setTab] = useTab(TABS, "missions");
  const [form, setForm] = useForm<FormState>("PREHOSPITAL_RECORD");
  const [notice, setNotice] = useState<string | null>(null);
  const [selected, setSelected] = useState("");
  const [unitIndex, setUnitIndex] = useState(0);
  const [dossier, setDossier] = useState<string | null>(null);
  const active = episodes.filter((episode) => MISSION_STEPS.findIndex((step) => step.code === missionStage(episode)) >= 2 && missionStage(episode) !== "AVAILABLE");
  const current = active.find((episode) => episode.id === selected) ?? active[0];
  const work = works?.[unitIndex];

  const submit = async (values: Record<string, string>) => {
    if (!form) return;
    try {
      setNotice(await recordOn({ unitId: form.episode.unitId, episodeId: form.episode.id }, form.type, form.title.split(" — ")[0], form.fields, values, undefined, "PREHOSPITAL_RECORD"));
      await form.then?.();
      setForm(null); void reload();
    } catch { /* reported globally */ }
  };
  const advance = async (episode: UnitEpisode, code: string) => {
    try {
      const saved = await recordCareEvent({ careUnitId: episode.unitId, episodeId: episode.id, type: "MISSION_STEP", summary: STEP_LABEL[code], payload: { stage: code } }, `${STEP_LABEL[code]} · ${patientName(episode.patient)}`);
      setNotice(isQueued(saved) ? "Hors ligne : étape horodatée sur l’appareil, envoyée au retour du réseau." : `${STEP_LABEL[code]} — ${hhmm(new Date().toISOString())}`);
      void reload();
    } catch { /* reported globally */ }
  };
  const open = (episode: UnitEpisode, title: string, fields: FieldDef[], type: string, extra?: Partial<FormState>) => setForm({ title: `${title} — ${patientName(episode.patient)}`, fields, type, episode, ...extra });
  const openHandover = async (episode: UnitEpisode) => {
    const detail = await fetchEpisode(episode.id).catch(() => null);
    const transport = detail?.events.filter((event) => event.type === "TRANSPORT_RECORD").pop();
    open(episode, "Transmission hospitalière", HANDOVER_FIELDS, "PREHOSPITAL_HANDOVER", {
      initial: { summary: detail ? handoverSummary(detail) : "", hospital: String(transport?.payload?.destination ?? ""), transferTime: hhmm(new Date().toISOString()) },
      then: async () => { if (missionStage(episode) === "AT_DESTINATION") await advance(episode, "HANDOVER"); },
    });
  };

  if (works && !works.length) return <section className="p-6"><PageMeta title="Ambulance | Aulia Care" description="Ambulance terrain" /><NoUnit kindLabel="Ambulance" /></section>;
  const embedded = (moduleTab: AmbulanceTab) => work ? (
    <div className="space-y-3">
      {(works?.length ?? 0) > 1 && <Field label="Unité"><select className={`${inputClass} w-auto`} value={unitIndex} onChange={(e) => setUnitIndex(Number(e.target.value))}>{works!.map((item, index) => <option key={item.unit.id} value={index}>{item.unit.name}</option>)}</select></Field>}
      <AmbulanceModule worklist={work} tab={moduleTab} reload={() => void reload()} openDossier={setDossier} setTab={() => undefined} />
    </div>
  ) : null;
  const missionActions = (episode: UnitEpisode) => {
    const step = FIELD_STEPS[missionStage(episode)];
    return <>
      {step && <Button small onClick={() => void advance(episode, step.next)}>{step.label}</Button>}
      {missionStage(episode) === "AT_DESTINATION" && <Button small onClick={() => void openHandover(episode)}>Transmettre à l’hôpital</Button>}
    </>;
  };

  let content: React.ReactNode = null;
  switch (tab) {
    case "missions":
      content = <CaseList title="Missions attribuées et en cours" episodes={active} empty="Aucune mission attribuée. Les missions sont créées et attribuées par le centre de régulation." render={(episode) => (
        <CaseRow key={episode.id} episode={episode} onOpen={() => { setSelected(episode.id); setTab("current"); }} subtitle={<><Badge tone={["STAT", "ASAP"].includes(episode.priority) ? "red" : "slate"}>{episode.priority}</Badge> {STEP_LABEL[missionStage(episode)]} · {episode.reason ?? "—"}{episode.locationLabel ? ` · ${episode.locationLabel}` : ""}</>}
          actions={writableRole(episode.unitRole) ? missionActions(episode) : undefined} />
      )} />;
      break;
    case "current":
      content = !current ? <Empty>Aucune intervention en cours.</Empty> : (
        <div className="space-y-4">
          {active.length > 1 && <select className={`${inputClass} w-auto`} value={current.id} onChange={(e) => setSelected(e.target.value)}>{active.map((item) => <option key={item.id} value={item.id}>{patientName(item.patient)} · {STEP_LABEL[missionStage(item)]}</option>)}</select>}
          <Card title={`${patientName(current.patient)} — ${STEP_LABEL[missionStage(current)]}`} actions={writableRole(current.unitRole) ? missionActions(current) : undefined}>
            <ol className="flex flex-wrap gap-1 text-xs">{MISSION_STEPS.map((step) => <li key={step.code} className={`rounded px-1.5 py-0.5 ${stepAt(current, step.code) || missionStage(current) === step.code ? "bg-aulia-teal/15 text-aulia-navy" : "bg-slate-100 text-slate-400 dark:bg-slate-800"}`}>{step.label}{stepAt(current, step.code) ? ` ${hhmm(stepAt(current, step.code)!)}` : ""}</li>)}</ol>
            {writableRole(current.unitRole) && <div className="mt-3 flex flex-wrap gap-2">
              <Button tone="secondary" onClick={() => open(current, "Bilan initial", ASSESSMENT_FIELDS, "PREHOSPITAL_ASSESSMENT")}>Bilan initial</Button>
              <Button tone="secondary" onClick={() => open(current, "Constantes", VITALS_FIELDS, "VITALS")}>+ Constantes</Button>
              <Button tone="secondary" onClick={() => open(current, "Soins et traitements", CARE_FIELDS, "PREHOSPITAL_CARE")}>+ Soins / traitements</Button>
              <Button tone="secondary" onClick={() => open(current, "Transport", TRANSPORT_FIELDS, "TRANSPORT_RECORD")}>Transport</Button>
            </div>}
            <p className="mt-2 text-xs text-slate-500">Chaque étape est horodatée au moment du clic, même hors réseau (envoi au retour de la connexion).</p>
          </Card>
          <PrehospitalRecord episodeId={current.id} refreshKey={notice ?? ""} />
        </div>
      );
      break;
    case "record":
      content = <CaseList title="Dossiers préhospitaliers en cours" episodes={active} empty="Aucun dossier en cours." render={(episode) => <CaseRow key={episode.id} episode={episode} subtitle={STEP_LABEL[missionStage(episode)]} onOpen={() => setDossier(episode.id)}
        actions={writableRole(episode.unitRole) ? <><Button small tone="secondary" onClick={() => open(episode, "Bilan initial", ASSESSMENT_FIELDS, "PREHOSPITAL_ASSESSMENT")}>Bilan</Button><Button small tone="secondary" onClick={() => open(episode, "Constantes", VITALS_FIELDS, "VITALS")}>Constantes</Button></> : undefined} />} />;
      break;
    case "transport":
      content = <CaseList title="Transports sanitaires" episodes={active.filter((episode) => ["PATIENT_CONTACT", "TRANSPORT", "AT_DESTINATION"].includes(missionStage(episode)))} empty="Aucun transport en cours." render={(episode) => <CaseRow key={episode.id} episode={episode}
        subtitle={`Départ ${stepAt(episode, "TRANSPORT") ? hhmm(stepAt(episode, "TRANSPORT")!) : "—"} · arrivée ${stepAt(episode, "AT_DESTINATION") ? hhmm(stepAt(episode, "AT_DESTINATION")!) : "—"}`}
        actions={writableRole(episode.unitRole) ? <><Button small tone="secondary" onClick={() => open(episode, "Transport", TRANSPORT_FIELDS, "TRANSPORT_RECORD")}>Fiche transport</Button>{missionActions(episode)}</> : undefined} />} />;
      break;
    case "handover":
      content = <CaseList title="Transmissions à faire" episodes={active.filter((episode) => ["TRANSPORT", "AT_DESTINATION"].includes(missionStage(episode)))} empty="Aucun patient en attente de transmission." render={(episode) => <CaseRow key={episode.id} episode={episode} subtitle={STEP_LABEL[missionStage(episode)]}
        actions={writableRole(episode.unitRole) ? <Button small onClick={() => void openHandover(episode)}>Transmettre</Button> : undefined} />} />;
      break;
    case "fleet":
      content = embedded("vehicles");
      break;
    case "teams":
      content = embedded("teams");
      break;
    case "equipment":
      content = embedded("equipment");
      break;
    case "stats":
      content = <MissionStats units={(works ?? []).map((item) => item.unit.id)} />;
      break;
  }

  return (
    <SpecialtyShell title="Ambulance terrain" subtitle="Missions de l’équipe, étapes horodatées, dossier préhospitalier, transport et transmission électronique à l’hôpital. La régulation se fait dans le centre de régulation."
      tabs={TABS.map((item) => ({ ...item, count: item.id === "handover" ? active.filter((episode) => missionStage(episode) === "AT_DESTINATION").length : undefined }))} tab={tab} setTab={setTab}>
      <PageMeta title="Ambulance terrain | Aulia Care" description="Ambulance terrain" />
      {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
      {notice && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{notice}</p>}
      {content}
      {form && <FormDialog title={form.title} fields={form.fields} initial={form.initial} onClose={() => setForm(null)} onSubmit={submit}
        note={form.type === "PREHOSPITAL_HANDOVER" ? "La transmission rejoint l’historique du patient : identité, motif, bilan, constantes successives, soins, traitements, événements, heure et professionnel qui reçoit." : undefined} />}
      {dossier && work && <EpisodeDossier episodeId={dossier} unit={work.unit} role={work.unitRole} stageLabels={STEP_LABEL} onClose={() => setDossier(null)} onChanged={() => void reload()} />}
    </SpecialtyShell>
  );
}

function PrehospitalRecord({ episodeId, refreshKey }: { episodeId: string; refreshKey: string }) {
  const [detail, setDetail] = useState<EpisodeDetail | null>(null);
  useEffect(() => { void fetchEpisode(episodeId).then(setDetail).catch(() => setDetail(null)); }, [episodeId, refreshKey]);
  const events = (detail?.events ?? []).filter((event) => ["PREHOSPITAL_ASSESSMENT", "VITALS", "PREHOSPITAL_CARE", "TRANSPORT_RECORD", "PREHOSPITAL_HANDOVER"].includes(event.type) && !event.correctsEventId);
  return <Card title="Dossier préhospitalier">{events.length ? <ol className="space-y-1 text-sm">{events.map((event) => <li key={event.id} className="rounded-lg border border-slate-100 p-2 dark:border-slate-800"><span className="text-xs text-slate-500">{hhmm(event.occurredAt)} · {event.type.replace(/_/g, " ").toLowerCase()}</span><br />{event.summary}</li>)}</ol> : <Empty>Rien de documenté pour l’instant.</Empty>}</Card>;
}

/** Delays and volumes of the missions, from the timestamped steps. */
export function MissionStats({ units }: { units: string[] }) {
  const [days, setDays] = useState(30);
  const [missions, setMissions] = useState<CareEpisode[]>([]);
  useEffect(() => { void Promise.all(units.map((unitId) => fetchUnitHistory(unitId, days))).then((rows) => setMissions(rows.flat())).catch(() => setMissions([])); }, [units, days]);
  const delay = (from: string, to: string) => {
    const values = missions.map((episode) => { const a = stepAt(episode, from); const b = stepAt(episode, to); return a && b ? (Date.parse(b) - Date.parse(a)) / 60_000 : null; }).filter((value): value is number => value !== null && value >= 0).sort((a, b) => a - b);
    return values.length ? `${Math.round(values[Math.floor(values.length / 2)])} min` : "—";
  };
  const destinations = useMemo(() => Object.entries(missions.reduce<Record<string, number>>((acc, episode) => { const value = episode.locationLabel || "Non précisé"; acc[value] = (acc[value] ?? 0) + 1; return acc; }, {})).sort((a, b) => b[1] - a[1]).slice(0, 8), [missions]);
  return (
    <div className="space-y-4">
      <Field label="Période"><select className={`${inputClass} w-auto`} value={days} onChange={(e) => setDays(Number(e.target.value))}>{[7, 30, 90, 365].map((value) => <option key={value} value={value}>{value} jours</option>)}</select></Field>
      <div className="grid gap-3 sm:grid-cols-3 xl:grid-cols-6">
        <Stat label="Missions" value={missions.length} /><Stat label="Transports réalisés" value={missions.filter((episode) => stepAt(episode, "TRANSPORT")).length} />
        <Stat label="Appel → engagement (médiane)" value={delay("CALL", "DISPATCHED")} /><Stat label="Engagement → sur place" value={delay("DISPATCHED", "ON_SCENE")} />
        <Stat label="Sur place → départ" value={delay("ON_SCENE", "TRANSPORT")} /><Stat label="Transport → arrivée" value={delay("TRANSPORT", "AT_DESTINATION")} />
      </div>
      <Card title="Lieux d’intervention les plus fréquents">{destinations.length ? <ul className="space-y-1 text-sm">{destinations.map(([label, value]) => <li key={label} className="flex justify-between"><span>{label}</span><strong>{value}</strong></li>)}</ul> : <Empty>Aucune mission.</Empty>}</Card>
      <p className="text-xs text-slate-500">Médianes calculées sur les étapes horodatées par les équipes ; une étape non documentée exclut la mission du délai concerné.</p>
    </div>
  );
}

