import { useState } from "react";
import PageMeta from "../../components/common/PageMeta";
import { patientName, recordCareEvent } from "../../api/careWorkflow";
import { AmbulanceModule, MISSION_STEPS, type AmbulanceTab } from "../Unites/ambulance/AmbulanceModule";
import { EpisodeDossier } from "../Unites/shared";
import { Badge, Button, Field, inputClass } from "../Unites/ui";
import { MissionStats, missionStage } from "../Ambulance/EspaceAmbulance";
import { CaseList, CaseRow, FormDialog, NoUnit, recordOn, SpecialtyShell, useForm, useTab, useUnitsOfKind, writableRole, type FieldDef, type UnitEpisode } from "../Specialites/shared";
import { tr, tx, txn } from "../../i18n";

const TABS = [
  { id: "center", label: "Centre de mission" }, { id: "calls", label: "Appels et demandes" }, { id: "regulation", label: "Régulation médicale" },
  { id: "missions", label: "Missions et interventions" }, { id: "stats", label: "Rapports et statistiques" },
] as const;
const STEP_LABEL = Object.fromEntries(MISSION_STEPS.map((step) => [step.code, step.label]));

/** Medical regulation decision: priority, orientation, means and destination, decided by a professional. */
const REGULATION_FIELDS: FieldDef[] = [
  { key: "assessment", label: "Évaluation de la demande", long: true, required: true },
  { key: "priority", label: "Niveau de priorité", options: ["P0 — détresse vitale, départ immédiat", "P1 — urgence vraie", "P2 — urgence relative", "P3 — conseil / pas d’envoi"], required: true },
  { key: "means", label: "Moyen engagé", options: ["Ambulance", "Ambulance + médecin", "Transport non urgent", "Conseil médical seul", "Orientation vers une structure"], required: true },
  { key: "destination", label: "Établissement destinataire" }, { key: "advice", label: "Conseils donnés à l’appelant", long: true },
];

/**
 * The regulation centre: receives requests, prioritises them and engages the
 * means. Kept apart from the field crews' space ("Ambulance terrain").
 */
export default function CentreRegulation() {
  const { works, episodes, error, reload } = useUnitsOfKind("AMBULANCE");
  const [tab, setTab] = useTab(TABS, "center");
  const [form, setForm] = useForm<{ episode: UnitEpisode }>("PREHOSPITAL_RECORD");
  const [notice, setNotice] = useState<string | null>(null);
  const [unitIndex, setUnitIndex] = useState(0);
  const [dossier, setDossier] = useState<string | null>(null);
  const work = works?.[unitIndex];
  const toRegulate = episodes.filter((episode) => missionStage(episode) === "CALL");

  if (works && !works.length) return <section className="p-6"><PageMeta title={tx("Régulation | Aulia Care")} description={tx("Centre de régulation")} /><NoUnit kindLabel="Ambulance" /></section>;
  const embedded = (moduleTab: AmbulanceTab) => work ? (
    <div className="space-y-3">
      {(works?.length ?? 0) > 1 && <Field label={tx("Unité")}><select className={`${inputClass} w-auto`} value={unitIndex} onChange={(e) => setUnitIndex(Number(e.target.value))}>{works!.map((item, index) => <option key={item.unit.id} value={index}>{txn(item.unit.name)}</option>)}</select></Field>}
      <AmbulanceModule worklist={work} tab={moduleTab} reload={() => void reload()} openDossier={setDossier} setTab={(next) => setTab(next === "calls" ? "calls" : next === "dispatch" || next === "missions" ? "missions" : "center")} />
    </div>
  ) : null;

  const regulate = async (values: Record<string, string>) => {
    if (!form) return;
    try {
      const episode = form.episode;
      setNotice(await recordOn({ unitId: episode.unitId, episodeId: episode.id }, "REGULATION_DECISION", "Décision de régulation", REGULATION_FIELDS, values, undefined, "PREHOSPITAL_RECORD"));
      const priority = values.priority.startsWith("P0") ? "STAT" : values.priority.startsWith("P1") ? "ASAP" : values.priority.startsWith("P2") ? "URGENT" : "ROUTINE";
      await recordCareEvent({ careUnitId: episode.unitId, episodeId: episode.id, type: "MISSION_STEP", summary: STEP_LABEL.QUALIFIED, payload: { stage: "QUALIFIED" }, episodeUpdate: { version: episode.version, priority } }, `${STEP_LABEL.QUALIFIED} · ${patientName(episode.patient)}`);
      setForm(null); void reload();
    } catch { /* reported globally */ }
  };

  let content: React.ReactNode = null;
  switch (tab) {
    case "center": content = embedded("overview"); break;
    case "calls": content = embedded("calls"); break;
    case "regulation":
      content = <CaseList title={tx("Demandes à réguler")} episodes={toRegulate} empty="Aucune demande en attente de régulation." render={(episode) => (
        <CaseRow key={episode.id} episode={episode} onOpen={() => setDossier(episode.id)} subtitle={<><Badge tone="amber">{txn(STEP_LABEL[missionStage(episode)])}</Badge> {txn(episode.reason) ?? "—"}{episode.locationLabel ? ` · ${episode.locationLabel}` : ""}</>}
          actions={writableRole(episode.unitRole) ? <Button small onClick={() => setForm({ episode })}>{tx("Réguler")}</Button> : undefined} />
      )} />;
      break;
    case "missions": content = embedded("dispatch"); break;
    case "stats": content = <MissionStats units={(works ?? []).map((item) => item.unit.id)} />; break;
  }

  return (
    <SpecialtyShell title={tx("Centre de régulation")} subtitle={tx("Réception des demandes, évaluation et priorité, choix du moyen et de l’établissement destinataire, engagement des équipes. Distinct de l’espace des ambulanciers.")}
      tabs={TABS.map((item) => ({ ...item, count: item.id === "regulation" ? toRegulate.length : undefined }))} tab={tab} setTab={setTab}>
      <PageMeta title={tx("Centre de régulation | Aulia Care")} description={tx("Centre de régulation")} />
      {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{txn(error)}</p>}
      {notice && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{txn(notice)}</p>}
      {txn(content)}
      {form && <FormDialog title={tr("Régulation — {0}", patientName(form.episode.patient))} fields={REGULATION_FIELDS} onClose={() => setForm(null)} onSubmit={regulate} note={tx("La priorité et le moyen sont décidés par le régulateur ; la demande passe ensuite à « Appel qualifié » pour l’engagement d’une équipe.")} />}
      {dossier && work && <EpisodeDossier episodeId={dossier} unit={txn(work.unit)} role={work.unitRole} stageLabels={STEP_LABEL} onClose={() => setDossier(null)} onChanged={() => void reload()} />}
    </SpecialtyShell>
  );
}
