import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import PageMeta from "../../components/common/PageMeta";
import { fetchEpisode, fetchResources, fetchUnitHistory, patientName, recordCareEvent, type CareEpisode, type CareEvent, type CareResource, type EpisodeDetail, type PatientSummary } from "../../api/careWorkflow";
import { fetchUnitEvents } from "../Unites/maternite/maternityApi";
import { ResourcesBoard } from "../Unites/ResourcesBoard";
import { PatientSearch } from "../Unites/shared";
import { Badge, Button, Card, Dialog, Empty, Field, inputClass, Stat } from "../Unites/ui";
import {
  CaseList, CaseRow, FormDialog, latest, NoUnit, recordOn, SpecialtyShell, timeLabel, useForm, useTab, useUnitsOfKind, writableRole,
  type FieldDef, type UnitEpisode,
} from "../Specialites/shared";
import { tr, tx, txn } from "../../i18n";

const TABS = [
  { id: "dashboard", label: "Tableau de bord" }, { id: "consults", label: "Consultations chirurgicales" }, { id: "program", label: "Programme opératoire" },
  { id: "preop", label: "Préparation préopératoire" }, { id: "live", label: "Interventions en cours" }, { id: "reports", label: "Comptes rendus opératoires" },
  { id: "postop", label: "Suivi postopératoire" }, { id: "material", label: "Matériel chirurgical" }, { id: "histology", label: "Histologie & anatomopathologie" },
  { id: "stats", label: "Rapports & statistiques" },
] as const;

const CONSULT_FIELDS: FieldDef[] = [
  { key: "reason", label: "Motif de consultation", required: true }, { key: "symptoms", label: "Symptômes", long: true }, { key: "exam", label: "Examen clinique", long: true },
  { key: "diagnosis", label: "Diagnostic", required: true }, { key: "indication", label: "Indication opératoire", options: ["Oui", "Non", "À discuter en staff"], required: true },
  { key: "plannedProcedure", label: "Intervention envisagée" }, { key: "workup", label: "Examens complémentaires demandés", long: true }, { key: "decision", label: "Décision et information du patient", long: true },
];
const PREOP_FIELDS: FieldDef[] = [
  { key: "checks", label: "Vérifications", type: "checklist", required: true, items: ["Identité vérifiée (bracelet)", "Consentement signé", "Dossier complet", "Examens préopératoires disponibles", "Allergies vérifiées", "Site opératoire marqué", "À jeun", "Préparation cutanée", "Bijoux et prothèses retirés", "Sang disponible si prévu"] },
  { key: "antibiotic", label: "Antibioprophylaxie" }, { key: "notes", label: "Remarques", long: true },
];
const TEAM_FIELDS: FieldDef[] = [
  { key: "surgeon", label: "Chirurgien responsable", required: true }, { key: "assistants", label: "Aides opératoires" }, { key: "anesthesiologist", label: "Anesthésiste" },
  { key: "scrubNurse", label: "Instrumentiste" }, { key: "circulatingNurse", label: "Infirmier circulant" },
];
const INCIDENT_FIELDS: FieldDef[] = [
  { key: "kind", label: "Nature", options: ["Hémorragie", "Lésion d’organe", "Problème de matériel", "Erreur de compte (compresses, instruments)", "Changement de stratégie", "Autre"], required: true },
  { key: "severity", label: "Gravité", options: ["Mineure", "Modérée", "Grave"] }, { key: "details", label: "Description et conduite tenue", long: true, required: true },
];
const REPORT_FIELDS: FieldDef[] = [
  { key: "indication", label: "Indication", required: true }, { key: "procedure", label: "Procédure réellement effectuée", required: true }, { key: "approach", label: "Voie d’abord" },
  { key: "findings", label: "Constatations", long: true, required: true }, { key: "diagnosis", label: "Diagnostic opératoire", required: true }, { key: "steps", label: "Déroulement", long: true },
  { key: "bloodLoss", label: "Pertes sanguines estimées (ml)", type: "number" }, { key: "drains", label: "Drains" }, { key: "specimens", label: "Prélèvements (histologie)" },
  { key: "complications", label: "Complications", long: true }, { key: "result", label: "Résultat" }, { key: "postopOrders", label: "Consignes et recommandations postopératoires", long: true, required: true },
];
const POSTOP_FIELDS: FieldDef[] = [
  { key: "day", label: "Jour postopératoire (J…)" }, { key: "condition", label: "État du patient" }, { key: "wound", label: "Plaie", options: ["Propre", "Inflammatoire", "Écoulement", "Désunion"] },
  { key: "dressing", label: "Pansement" }, { key: "drains", label: "Drains (débit)" }, { key: "pain", label: "Douleur (0-10)", type: "number" }, { key: "evolution", label: "Évolution", long: true },
  { key: "orders", label: "Prescriptions", long: true }, { key: "complications", label: "Complications", long: true },
];
const IMPLANT_FIELDS: FieldDef[] = [
  { key: "name", label: "Dispositif / implant / consommable", required: true }, { key: "manufacturer", label: "Fabricant" }, { key: "reference", label: "Référence" },
  { key: "lot", label: "N° de lot", required: true }, { key: "serial", label: "N° de série" }, { key: "expiry", label: "Péremption", type: "date" }, { key: "quantity", label: "Quantité", type: "number" },
];
const SAMPLE_FIELDS: FieldDef[] = [
  { key: "nature", label: "Nature du prélèvement", required: true }, { key: "site", label: "Site" }, { key: "fixation", label: "Fixation", options: ["Formol", "Frais", "Autre"] },
  { key: "laboratory", label: "Laboratoire destinataire", required: true }, { key: "question", label: "Renseignements cliniques / question posée", long: true },
];
const RESULT_FIELDS: FieldDef[] = [{ key: "result", label: "Compte rendu anatomopathologique", long: true, required: true }, { key: "conclusion", label: "Conclusion", required: true }, { key: "receivedOn", label: "Reçu le", type: "date" }];

const LIVE = ["IN_ROOM", "ANESTHESIA", "INCISION", "CLOSURE"];
const stageOf = (episode: UnitEpisode) => String(latest(episode, "SURGERY_STEP")?.payload?.stage ?? episode.stage ?? "SCHEDULED");
const scheduleOf = (episode: UnitEpisode) => (latest(episode, "SURGERY_SCHEDULED")?.payload ?? {}) as { start?: string; durationMinutes?: number; room?: string; procedure?: string; surgeon?: string };
const isToday = (iso?: string) => Boolean(iso) && new Date(iso!).toDateString() === new Date().toDateString();
const URGENT = ["STAT", "ASAP", "URGENT"];

type FormState = { title: string; fields: FieldDef[]; type: string; unitId: string; episode?: UnitEpisode; patientId?: string; initial?: Record<string, string>; then?: () => Promise<void> };

/**
 * The surgeon's space over the surgical units they belong to. Every
 * intervention has a single operative record; the anesthesia record of the
 * same intervention is shown beside it, read-only: linked, never merged.
 */
export default function EspaceChirurgie() {
  const { works, episodes, error, reload } = useUnitsOfKind("SURGERY");
  const [tab, setTab] = useTab(TABS, "dashboard");
  const [form, setForm] = useForm<FormState>("OPERATIVE_RECORD");
  const [notice, setNotice] = useState<string | null>(null);
  const [dossier, setDossier] = useState<string | null>(null);
  const [rooms, setRooms] = useState<CareResource[]>([]);
  useEffect(() => { void Promise.all((works ?? []).map((work) => fetchResources(work.unit.id))).then((rows) => setRooms(rows.flat())).catch(() => undefined); }, [works]);

  const at = (...stages: string[]) => episodes.filter((episode) => stages.includes(stageOf(episode)));
  const missingReport = at("OUT_OF_ROOM", "RECOVERY", "POSTOP").filter((episode) => !latest(episode, "OPERATIVE_REPORT"));
  const unprepared = at("SCHEDULED", "PREOP").filter((episode) => isToday(scheduleOf(episode).start) && !latest(episode, "PREOP_CHECK"));
  const units = (works ?? []).map((work) => ({ id: work.unit.id, name: work.unit.name, role: work.unitRole }));
  const defaultUnit = units[0]?.id ?? "";

  const submit = async (values: Record<string, string>) => {
    if (!form) return;
    try {
      setNotice(await recordOn({ unitId: form.unitId, episodeId: form.episode?.id, patientId: form.patientId }, form.type, form.title.split(" — ")[0], form.fields, values, undefined, "OPERATIVE_RECORD"));
      await form.then?.();
      setForm(null);
      void reload();
    } catch { /* reported globally */ }
  };
  const step = async (episode: UnitEpisode, stage: string, label: string) => {
    try { await recordCareEvent({ careUnitId: episode.unitId, episodeId: episode.id, type: "SURGERY_STEP", summary: label, payload: { stage } }, `${label} · ${patientName(episode.patient)}`); void reload(); } catch { /* reported globally */ }
  };
  const open = (episode: UnitEpisode, title: string, fields: FieldDef[], type: string, initial?: Record<string, string>) => setForm({ title: `${title} — ${patientName(episode.patient)}`, fields, type, unitId: episode.unitId, episode, initial });
  const planned = (episode: UnitEpisode) => { const s = scheduleOf(episode); return [s.procedure, s.start ? timeLabel(s.start) : null, s.room].filter(Boolean).join(" · "); };
  const row = (episode: UnitEpisode, actions?: React.ReactNode, subtitle?: React.ReactNode) => <CaseRow key={episode.id} episode={episode} subtitle={txn(subtitle) ?? txn(planned(episode))} onOpen={() => setDossier(episode.id)} actions={writableRole(episode.unitRole) ? actions : undefined} />;

  if (works && !works.length) return <section className="p-6"><PageMeta title={tx("Chirurgie | Aulia Care")} description={tx("Espace chirurgie")} /><NoUnit kindLabel="Chirurgie / bloc opératoire" /></section>;

  let content: React.ReactNode = null;
  switch (tab) {
    case "dashboard": {
      const today = episodes.filter((episode) => isToday(scheduleOf(episode).start));
      const freeRooms = rooms.filter((room) => room.kind === "ROOM" && room.status === "AVAILABLE");
      content = (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3 xl:grid-cols-6">
            <Stat label={tx("Interventions du jour")} value={today.length} /><Stat label={tx("En attente")} value={at("SCHEDULED", "PREOP").length} /><Stat label={tx("En cours")} value={at(...LIVE).length} />
            <Stat label={tx("Salles disponibles")} value={`${freeRooms.length} / ${rooms.filter((room) => room.kind === "ROOM").length}`} />
            <Stat label={tx("Urgences chirurgicales")} value={episodes.filter((episode) => URGENT.includes(episode.priority)).length} tone={episodes.some((episode) => URGENT.includes(episode.priority)) ? "red" : undefined} />
            <Stat label={tx("Comptes rendus à rédiger")} value={missingReport.length} tone={missingReport.length ? "amber" : undefined} />
          </div>
          <CaseList title={tx("Alertes")} episodes={[...unprepared, ...missingReport]} empty="Aucune alerte : préparations et comptes rendus à jour." render={(episode) => row(episode,
            latest(episode, "OPERATIVE_REPORT") || !["OUT_OF_ROOM", "RECOVERY", "POSTOP"].includes(stageOf(episode)) ? <Button small onClick={() => open(episode, "Préparation préopératoire", PREOP_FIELDS, "PREOP_CHECK")}>{tx("Préparer")}</Button> : <Button small onClick={() => openReport(episode)}>{tx("Rédiger le CR")}</Button>,
            `${["OUT_OF_ROOM", "RECOVERY", "POSTOP"].includes(stageOf(episode)) ? "Compte rendu opératoire manquant" : "Préparation du jour non faite"} · ${planned(episode)}`)} />
          <CaseList title={tx("Interventions du jour")} episodes={today} empty="Aucune intervention programmée aujourd’hui." render={(episode) => row(episode, undefined, <>{txn(planned(episode))} · <Badge tone={URGENT.includes(episode.priority) ? "red" : "slate"}>{txn(stageOf(episode))}</Badge></>)} />
        </div>
      );
      break;
    }
    case "consults":
      content = <Consults units={units} defaultUnit={defaultUnit} onConsult={(unitId, patient) => setForm({ title: `Consultation chirurgicale — ${patientName(patient)}`, fields: CONSULT_FIELDS, type: "SURGICAL_CONSULT", unitId, patientId: patient.id })} refreshKey={notice ?? ""} />;
      break;
    case "program": {
      const sorted = [...episodes].sort((a, b) => String(scheduleOf(a).start ?? a.createdAt).localeCompare(String(scheduleOf(b).start ?? b.createdAt)));
      content = (
        <Card title={tx("Programme opératoire")} actions={units.map((unit) => <Link key={unit.id} to={`/unites/${unit.id}?onglet=schedule`} className="text-sm font-semibold text-aulia-teal">{tx("Programmer dans")} {txn(unit.name)} →</Link>)}>
          {!sorted.length ? <Empty>{tx("Aucune intervention.")}</Empty> : <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm">
            <thead className="text-xs uppercase text-slate-500"><tr><th className="py-2">{tx("Heure")}</th><th>{tx("Durée")}</th><th>{tx("Patient")}</th><th>{tx("Intervention")}</th><th>{tx("Chirurgien")}</th><th>{tx("Anesthésie")}</th><th>{tx("Salle")}</th><th>{tx("Priorité")}</th><th>{tx("Étape")}</th></tr></thead>
            <tbody>{sorted.map((episode) => { const s = scheduleOf(episode); const anesthesia = latest(episode, "ANESTHESIA_PREOP_CONSULT")?.payload; return (
              <tr key={episode.id} className="cursor-pointer border-t border-slate-100 hover:bg-slate-50 dark:border-slate-800" onClick={() => setDossier(episode.id)}>
                <td className="py-1.5">{s.start ? txn(timeLabel(s.start)) : "—"}</td><td>{s.durationMinutes ? tr("{0} min", s.durationMinutes) : "—"}</td><td className="font-semibold">{txn(patientName(episode.patient))}</td><td>{txn(s.procedure) ?? txn(episode.reason) ?? "—"}</td>
                <td>{txn(s.surgeon) ?? "—"}</td><td>{anesthesia ? `${String(anesthesia.technique ?? "")} · ${String(anesthesia.asa ?? "")}` : <Badge tone="amber">{tx("non évaluée")}</Badge>}</td><td>{txn(s.room) ?? "—"}</td><td>{txn(episode.priority)}</td><td>{txn(stageOf(episode))}</td>
              </tr>); })}</tbody>
          </table></div>}
        </Card>
      );
      break;
    }
    case "preop":
      content = <CaseList title={tx("Préparation préopératoire")} episodes={at("SCHEDULED", "PREOP")} empty="Aucun patient à préparer." render={(episode) => {
        const check = latest(episode, "PREOP_CHECK");
        return row(episode, <><Button small tone="secondary" onClick={() => open(episode, "Préparation préopératoire", PREOP_FIELDS, "PREOP_CHECK")}>{tx("Checklist")}</Button>{stageOf(episode) === "SCHEDULED" && <Button small onClick={() => void step(episode, "PREOP", "Préparation")}>{tx("→ Préparation")}</Button>}{stageOf(episode) === "PREOP" && <Button small onClick={() => void step(episode, "IN_ROOM", "Entrée en salle")}>{tx("→ Entrée en salle")}</Button>}</>,
          <>{txn(planned(episode))} · {check ? <Badge tone="green">{tx("checklist faite")}</Badge> : <Badge tone="amber">{tx("checklist à faire")}</Badge>} {!latest(episode, "ANESTHESIA_PREOP_CONSULT") && <Badge tone="red">{tx("pas de consultation d’anesthésie")}</Badge>}</>);
      }} />;
      break;
    case "live":
      content = <CaseList title={tx("Interventions en cours")} episodes={at(...LIVE)} empty="Aucune intervention en cours." render={(episode) => row(episode, <>
        <Button small tone="secondary" onClick={() => open(episode, "Équipe opératoire", TEAM_FIELDS, "OPERATIVE_TEAM", { surgeon: scheduleOf(episode).surgeon ?? "" })}>{tx("Équipe")}</Button>
        <Button small tone="secondary" onClick={() => open(episode, "Incident opératoire", INCIDENT_FIELDS, "OPERATIVE_INCIDENT")}>{tx("Incident")}</Button>
        {stageOf(episode) === "ANESTHESIA" && <Button small onClick={() => void step(episode, "INCISION", "Incision")}>{tx("→ Incision")}</Button>}
        {stageOf(episode) === "INCISION" && <Button small onClick={() => void step(episode, "CLOSURE", "Fermeture")}>{tx("→ Fermeture")}</Button>}
        {stageOf(episode) === "CLOSURE" && <Button small tone="danger" onClick={() => void step(episode, "OUT_OF_ROOM", "Sortie de salle")}>{tx("→ Sortie de salle")}</Button>}
      </>, <>{txn(planned(episode))} · <strong>{txn(stageOf(episode))}</strong> {latest(episode, "SURGERY_STEP") && tr("depuis {0}", timeLabel(latest(episode, "SURGERY_STEP")!.occurredAt))}</>)} />;
      break;
    case "reports":
      content = <CaseList title={tx("Comptes rendus opératoires")} episodes={at("CLOSURE", "OUT_OF_ROOM", "RECOVERY", "POSTOP")} empty="Aucune intervention terminée en attente." render={(episode) => row(episode,
        <Button small tone={latest(episode, "OPERATIVE_REPORT") ? "secondary" : "primary"} onClick={() => openReport(episode)}>{latest(episode, "OPERATIVE_REPORT") ? tx("Compléter (nouvelle version)") : tx("Rédiger")}</Button>,
        <>{txn(planned(episode))} · {latest(episode, "OPERATIVE_REPORT") ? <Badge tone="green">{tx("rédigé")}</Badge> : <Badge tone="amber">{tx("à rédiger")}</Badge>}</>)} />;
      break;
    case "postop":
      content = <CaseList title={tx("Suivi postopératoire")} episodes={at("RECOVERY", "POSTOP")} empty="Aucun patient en suites opératoires." render={(episode) => row(episode, <Button small onClick={() => open(episode, "Suivi postopératoire", POSTOP_FIELDS, "POSTOP_FOLLOWUP")}>{tx("Visite")}</Button>)} />;
      break;
    case "material":
      content = <div className="space-y-4">
        <CaseList title={tx("Traçabilité des dispositifs")} episodes={at(...LIVE, "OUT_OF_ROOM", "RECOVERY")} empty="Aucune intervention en cours." render={(episode) => row(episode, <Button small tone="secondary" onClick={() => open(episode, "Dispositif utilisé", IMPLANT_FIELDS, "IMPLANT_USED")}>{tx("+ Dispositif")}</Button>)} />
        <Equipment units={units} />
      </div>;
      break;
    case "histology":
      content = <Histology units={units} episodes={episodes} onSample={(episode) => open(episode, "Prélèvement histologique", SAMPLE_FIELDS, "HISTOLOGY_SAMPLE")}
        onResult={(unitId, event) => setForm({ title: `Résultat anatomopathologique — ${patientName(event.patient)}`, fields: RESULT_FIELDS, type: "HISTOLOGY_RESULT", unitId, patientId: event.patientId ?? undefined, initial: { sampleId: event.id } as Record<string, string> })} refreshKey={notice ?? ""} />;
      break;
    case "stats":
      content = <Stats units={units} />;
      break;
  }

  function openReport(episode: UnitEpisode) {
    const s = scheduleOf(episode);
    const previous = latest(episode, "OPERATIVE_REPORT")?.payload as Record<string, string> | undefined;
    open(episode, "Compte rendu opératoire", REPORT_FIELDS, "OPERATIVE_REPORT", previous ?? { procedure: s.procedure ?? "", indication: episode.reason ?? "" });
  }

  return (
    <SpecialtyShell title={tx("Chirurgie")} subtitle={tx("Consultations, programme, préparation, interventions, comptes rendus, suites et histologie. Chaque intervention a un dossier opératoire unique, lié au dossier anesthésique sans être confondu avec lui.")}
      tabs={TABS.map((item) => ({ ...item, count: item.id === "reports" ? missingReport.length : item.id === "preop" ? unprepared.length : undefined }))} tab={tab} setTab={setTab}>
      <PageMeta title={tx("Chirurgie | Aulia Care")} description={tx("Espace chirurgie")} />
      {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{txn(error)}</p>}
      {notice && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{txn(notice)}</p>}
      {txn(content)}
      {form && <FormDialog title={txn(form.title)} fields={form.fields} initial={form.initial} onClose={() => setForm(null)} onSubmit={submit} note={form.type === "OPERATIVE_REPORT" ? tx("Prérempli avec l’intervention prévue : corrigez ce qui a réellement été fait. Une nouvelle version ne remplace jamais l’ancienne dans l’historique.") : undefined} />}
      {dossier && <OperativeDossier episodeId={dossier} onClose={() => setDossier(null)} />}
    </SpecialtyShell>
  );
}

/** The single operative record of one intervention, with the linked anesthesia record beside it. */
function OperativeDossier({ episodeId, onClose }: { episodeId: string; onClose: () => void }) {
  const [detail, setDetail] = useState<EpisodeDetail | null>(null);
  useEffect(() => { void fetchEpisode(episodeId).then(setDetail).catch(() => undefined); }, [episodeId]);
  const events = (detail?.events ?? []).filter((event) => !event.correctsEventId);
  const last = (type: string) => [...events].reverse().find((event) => event.type === type);
  const all = (type: string) => events.filter((event) => event.type === type);
  const schedule = (last("SURGERY_SCHEDULED")?.payload ?? {}) as Record<string, unknown>;
  const report = last("OPERATIVE_REPORT")?.payload as Record<string, unknown> | undefined;
  const team = last("OPERATIVE_TEAM")?.payload as Record<string, unknown> | undefined;
  const anesthesia = last("ANESTHESIA_PREOP_CONSULT")?.payload as Record<string, unknown> | undefined;
  const section = (title: string, ok: boolean, body: React.ReactNode) => (
    <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800"><p className="flex items-center justify-between text-sm font-semibold">{txn(title)}{ok ? <Badge tone="green">{tx("documenté")}</Badge> : <Badge tone="amber">{tx("manquant")}</Badge>}</p><div className="mt-1 text-sm text-slate-600 dark:text-slate-300">{txn(body)}</div></div>
  );
  const list = (rows: CareEvent[]) => rows.length ? <ul className="list-disc pl-5">{rows.map((event) => <li key={event.id}>{txn(event.summary)}</li>)}</ul> : "—";
  return (
    <Dialog title={detail ? tr("Dossier opératoire — {0}", patientName(detail.patient)) : tx("Dossier opératoire")} onClose={onClose} wide>
      {!detail ? <Empty>{tx("Chargement…")}</Empty> : (
        <div className="grid gap-2 md:grid-cols-2">
          {txn(section("Patient", true, `${patientName(detail.patient)} · ${detail.careUnit.name}`))}
          {txn(section("Chirurgien responsable", Boolean(team?.surgeon || schedule.surgeon), String(team?.surgeon ?? schedule.surgeon ?? "—")))}
          {txn(section("Équipe opératoire", Boolean(team), team ? [team.assistants && `Aides : ${String(team.assistants)}`, team.anesthesiologist && `Anesthésiste : ${String(team.anesthesiologist)}`, team.scrubNurse && `Instrumentiste : ${String(team.scrubNurse)}`, team.circulatingNurse && `Circulant : ${String(team.circulatingNurse)}`].filter(Boolean).join(" · ") : "—"))}
          {txn(section("Anesthésie associée (dossier distinct)", Boolean(anesthesia), anesthesia ? `${String(anesthesia.technique ?? "")} · ${String(anesthesia.asa ?? "")} · ${all("ANESTHESIA_DRUG").length} médicament(s), ${all("ANESTHESIA_EVENT").filter((event) => event.payload?.kind === "Incident").length} incident(s)` : "Pas de consultation préanesthésique"))}
          {txn(section("Procédure prévue", Boolean(schedule.procedure), `${String(schedule.procedure ?? "—")}${schedule.start ? ` · ${timeLabel(String(schedule.start))}` : ""}`))}
          {txn(section("Procédure réellement effectuée", Boolean(report?.procedure), String(report?.procedure ?? "—")))}
          {txn(section("Consommables et dispositifs", all("IMPLANT_USED").length + all("CONSUMABLE_USED").length > 0, list([...all("IMPLANT_USED"), ...all("CONSUMABLE_USED")])))}
          {txn(section("Prélèvements", all("HISTOLOGY_SAMPLE").length > 0 || Boolean(report?.specimens), all("HISTOLOGY_SAMPLE").length ? list(all("HISTOLOGY_SAMPLE")) : String(report?.specimens ?? "—")))}
          {txn(section("Incidents", true, all("OPERATIVE_INCIDENT").length ? list(all("OPERATIVE_INCIDENT")) : String(report?.complications ?? "Aucun déclaré")))}
          {txn(section("Compte rendu opératoire", Boolean(report), report ? `${String(report.diagnosis ?? "")} — ${String(report.findings ?? "")}` : "—"))}
          {txn(section("Consignes postopératoires", Boolean(report?.postopOrders), String(report?.postopOrders ?? "—")))}
        </div>
      )}
    </Dialog>
  );
}

function Consults({ units, defaultUnit, onConsult, refreshKey }: { units: Array<{ id: string; name: string }>; defaultUnit: string; onConsult: (unitId: string, patient: PatientSummary) => void; refreshKey: string }) {
  const [unitId, setUnitId] = useState(defaultUnit);
  const [rows, setRows] = useState<Array<CareEvent & { patient?: PatientSummary; patientId?: string | null }>>([]);
  useEffect(() => { if (unitId) void fetchUnitEvents(unitId, { types: ["SURGICAL_CONSULT"], from: new Date(Date.now() - 90 * 86_400_000).toISOString() }).then(setRows).catch(() => setRows([])); }, [unitId, refreshKey]);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title={tx("Nouvelle consultation")}>
        {units.length > 1 && <Field label={tx("Unité")}><select className={inputClass} value={unitId} onChange={(e) => setUnitId(e.target.value)}>{units.map((unit) => <option key={unit.id} value={unit.id}>{txn(unit.name)}</option>)}</select></Field>}
        <PatientSearch onPick={(patient) => onConsult(unitId, patient)} />
        <p className="mt-2 text-xs text-slate-500">{tx("Les antécédents, allergies et traitements du dossier restent visibles dans le dossier du patient ; seule la décision chirurgicale est saisie ici.")}</p>
      </Card>
      <Card title={tr("Consultations des 90 derniers jours ({0})", rows.length)}>
        {!rows.length ? <Empty>{tx("Aucune consultation.")}</Empty> : <ul className="space-y-2 text-sm">{[...rows].reverse().map((event) => (
          <li key={event.id} className="rounded-lg border border-slate-100 p-2 dark:border-slate-800">
            <p className="font-semibold">{txn(patientName(event.patient))} {event.payload?.indication === "Oui" && <Badge tone="teal">{tx("indication opératoire")}</Badge>}</p>
            <p className="text-xs text-slate-500">{txn(timeLabel(event.occurredAt))} · {txn(String(event.payload?.diagnosis ?? ""))} {event.payload?.plannedProcedure ? `→ ${String(event.payload.plannedProcedure)}` : ""}</p>
            {event.payload?.indication === "Oui" && <Link to={`/unites/${unitId}?onglet=schedule`} className="text-xs font-semibold text-aulia-teal">{tx("Programmer l’intervention →")}</Link>}
          </li>
        ))}</ul>}
      </Card>
    </div>
  );
}

function Equipment({ units }: { units: Array<{ id: string; name: string; role: UnitEpisode["unitRole"] }> }) {
  const [resources, setResources] = useState<Record<string, CareResource[]>>({});
  const load = useCallback(() => { for (const unit of units) void fetchResources(unit.id).then((rows) => setResources((current) => ({ ...current, [unit.id]: rows }))).catch(() => undefined); }, [units]);
  useEffect(() => { load(); }, [load]);
  return <>{units.map((unit) => <ResourcesBoard key={unit.id} unitId={unit.id} kind="EQUIPMENT" title={tr("Instruments et équipements — {0}", unit.name)} resources={resources[unit.id] ?? []} role={unit.role} reload={load}
    detailFields={[{ key: "set", label: "Boîte / set" }, { key: "sterilizedOn", label: "Stérilisé le" }, { key: "cycle", label: "Cycle de stérilisation" }, { key: "expiry", label: "Péremption stérile" }, { key: "nextMaintenance", label: "Prochaine maintenance" }]} />)}</>;
}

function Histology({ units, episodes, onSample, onResult, refreshKey }: { units: Array<{ id: string }>; episodes: UnitEpisode[]; onSample: (episode: UnitEpisode) => void; onResult: (unitId: string, sample: CareEvent & { patient?: PatientSummary; patientId?: string | null }) => void; refreshKey: string }) {
  const [rows, setRows] = useState<Array<CareEvent & { patient?: PatientSummary; patientId?: string | null; unitId: string }>>([]);
  useEffect(() => {
    const from = new Date(Date.now() - 365 * 86_400_000).toISOString();
    void Promise.all(units.map((unit) => fetchUnitEvents(unit.id, { types: ["HISTOLOGY_SAMPLE", "HISTOLOGY_RESULT"], from }).then((events) => events.map((event) => ({ ...event, unitId: unit.id }))))).then((all) => setRows(all.flat())).catch(() => setRows([]));
  }, [units, refreshKey]);
  const samples = rows.filter((row) => row.type === "HISTOLOGY_SAMPLE");
  const results = rows.filter((row) => row.type === "HISTOLOGY_RESULT");
  const resultOf = (sample: CareEvent) => results.find((result) => result.payload?.sampleId === sample.id);
  const pending = samples.filter((sample) => !resultOf(sample));
  return (
    <div className="space-y-4">
      <CaseList title={tx("Prélever pendant l’intervention")} episodes={episodes.filter((episode) => ["INCISION", "CLOSURE", "OUT_OF_ROOM"].includes(String(latest(episode, "SURGERY_STEP")?.payload?.stage ?? "")))} empty="Aucune intervention en cours." render={(episode) => <CaseRow key={episode.id} episode={episode} actions={<Button small tone="secondary" onClick={() => onSample(episode)}>{tx("+ Prélèvement")}</Button>} />} />
      <Card title={tr("Résultats attendus ({0})", pending.length)}>{!pending.length ? <Empty>{tx("Aucun résultat en attente.")}</Empty> : <ul className="space-y-2 text-sm">{pending.map((sample) => (
        <li key={sample.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 p-2 dark:border-slate-800"><span><strong>{txn(patientName(sample.patient))}</strong> · {txn(String(sample.payload?.nature ?? ""))} → {txn(String(sample.payload?.laboratory ?? ""))} {tx("· envoyé le")} {txn(timeLabel(sample.occurredAt))}</span><Button small onClick={() => onResult(sample.unitId, sample)}>{tx("Rattacher le résultat")}</Button></li>
      ))}</ul>}</Card>
      <Card title={tx("Résultats reçus")}>{!results.length ? <Empty>{tx("Aucun.")}</Empty> : <ul className="space-y-1 text-sm">{results.map((result) => <li key={result.id}>{txn(timeLabel(result.occurredAt))} · <strong>{txn(patientName(result.patient))}</strong> · {txn(String(result.payload?.conclusion ?? ""))}</li>)}</ul>}
        <p className="mt-2 text-xs text-slate-500">{tx("Chaque résultat est rattaché au dossier du patient et au prélèvement d’origine.")}</p></Card>
    </div>
  );
}

function Stats({ units }: { units: Array<{ id: string }> }) {
  const [days, setDays] = useState(90);
  const [history, setHistory] = useState<CareEpisode[]>([]);
  const [events, setEvents] = useState<CareEvent[]>([]);
  useEffect(() => {
    const from = new Date(Date.now() - days * 86_400_000).toISOString();
    void Promise.all(units.map((unit) => fetchUnitHistory(unit.id, days))).then((rows) => setHistory(rows.flat())).catch(() => setHistory([]));
    void Promise.all(units.map((unit) => fetchUnitEvents(unit.id, { types: ["OPERATIVE_REPORT"], from }))).then((rows) => setEvents(rows.flat())).catch(() => setEvents([]));
  }, [units, days]);
  const done = history.filter((episode) => episode.status === "COMPLETED");
  const cancelled = history.filter((episode) => episode.status === "CANCELLED");
  const durations = done.map((episode) => (episode.startedAt && episode.endedAt ? (Date.parse(episode.endedAt) - Date.parse(episode.startedAt)) / 60_000 : null)).filter((value): value is number => value !== null && value > 0);
  const complicated = events.filter((event) => String(event.payload?.complications ?? "").trim());
  const median = useMemo(() => { const sorted = [...durations].sort((a, b) => a - b); return sorted.length ? Math.round(sorted[Math.floor(sorted.length / 2)]) : null; }, [durations]);
  return (
    <div className="space-y-4">
      <Field label={tx("Période")}><select className={`${inputClass} w-auto`} value={days} onChange={(e) => setDays(Number(e.target.value))}>{[30, 90, 180, 365].map((value) => <option key={value} value={value}>{txn(value)} {tx("jours")}</option>)}</select></Field>
      <div className="grid gap-3 sm:grid-cols-5">
        <Stat label={tx("Interventions réalisées")} value={done.length} /><Stat label={tx("Annulations")} value={cancelled.length} />
        <Stat label={tx("Taux d’annulation")} value={done.length + cancelled.length ? `${Math.round((cancelled.length / (done.length + cancelled.length)) * 100)} %` : "—"} tone={cancelled.length ? "amber" : undefined} />
        <Stat label={tx("Durée médiane du parcours")} value={median === null ? "—" : `${Math.floor(median / 60)} h ${String(median % 60).padStart(2, "0")}`} />
        <Stat label={tx("CR avec complications")} value={`${complicated.length} / ${events.length}`} />
      </div>
      <p className="text-xs text-slate-500">{tx("Durée du parcours : de l’ouverture du dossier opératoire à sa clôture. L’occupation des salles se lit dans l’onglet Programme de l’unité.")}</p>
    </div>
  );
}
