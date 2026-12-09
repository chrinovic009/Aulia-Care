import { useCallback, useEffect, useMemo, useState } from "react";
import PageMeta from "../../components/common/PageMeta";
import { fetchEpisode, fetchUnitHistory, patientName, type CareEvent, type PatientSummary } from "../../api/careWorkflow";
import { createPregnancy, fetchPregnancies, fetchUnitEvents, updatePregnancy, type Pregnancy } from "../Unites/maternite/maternityApi";
import { DeliveryDialog, NEONATAL_FIELDS, NEWBORN_FIELDS, PARTOGRAM_FIELDS, POSTPARTUM_FIELDS, PRENATAL_FIELDS } from "../Unites/maternite/MaterniteModule";
import { PartogramChart } from "../Unites/maternite/Partogram";
import { PatientSearch } from "../Unites/shared";
import { Badge, Button, Card, Empty, Field, inputClass, Stat } from "../Unites/ui";
import {
  CaseList, CaseRow, FormDialog, NoUnit, recordOn, SpecialtyShell, timeLabel, useForm, useTab, useUnitsOfKind, writableRole,
  type FieldDef, type UnitEpisode,
} from "../Specialites/shared";
import { tr, tx, txn } from "../../i18n";

const TABS = [
  { id: "dashboard", label: "Tableau de bord" }, { id: "prenatal", label: "Consultations prénatales" }, { id: "records", label: "Dossiers obstétricaux" },
  { id: "triage", label: "Triage obstétrical" }, { id: "labour", label: "Travail & accouchement" }, { id: "partogram", label: "Partogramme" },
  { id: "deliveries", label: "Accouchements" }, { id: "postpartum", label: "Post-partum" }, { id: "newborns", label: "Nouveau-nés" },
  { id: "breastfeeding", label: "Allaitement" }, { id: "planning", label: "Planning & rendez-vous" }, { id: "stats", label: "Rapports & statistiques" },
] as const;

/** Obstetric triage: its own criteria, never the general emergency scale. */
const TRIAGE_FIELDS: FieldDef[] = [
  { key: "reason", label: "Motif d’admission", required: true }, { key: "gestationalAge", label: "Terme (SA)" },
  { key: "contractions", label: "Contractions", options: ["Aucune", "Irrégulières", "Régulières < 5 min", "Régulières ≤ 3 min"] },
  { key: "bleeding", label: "Saignement", options: ["Aucun", "Minime", "Abondant"] }, { key: "fluidLoss", label: "Perte de liquide", options: ["Non", "Oui — clair", "Oui — teinté / méconial"] },
  { key: "fetalMovements", label: "Mouvements fœtaux", options: ["Normaux", "Diminués", "Absents"] }, { key: "fetalHeart", label: "BCF (/min)", type: "number" },
  { key: "bloodPressure", label: "TA" }, { key: "pulse", label: "Pouls" }, { key: "temperature", label: "T°" },
  { key: "dangerSigns", label: "Signes de danger", type: "checklist", items: ["Convulsions", "Céphalées sévères / troubles visuels", "Douleur abdominale intense", "Fièvre", "Détresse respiratoire", "Procidence du cordon"] },
  { key: "priority", label: "Priorité retenue", options: ["Rouge — immédiate", "Orange — < 15 min", "Jaune — < 60 min", "Vert — différable"], required: true },
  { key: "orientation", label: "Orientation", options: ["Salle de naissance", "Observation", "Avis médical urgent", "Retour à domicile"], required: true },
];
const BREASTFEEDING_FIELDS: FieldDef[] = [
  { key: "latch", label: "Mise au sein", options: ["Efficace", "À accompagner", "Difficile"] }, { key: "frequency", label: "Tétées / 24 h", type: "number" },
  { key: "difficulties", label: "Difficultés", type: "checklist", items: ["Douleur", "Crevasses", "Engorgement", "Lait insuffisant (ressenti)", "Bébé somnolent", "Perte de poids du bébé"] },
  { key: "advice", label: "Conseils donnés", long: true }, { key: "followUp", label: "Suivi prévu" },
];
const PREGNANCY_FIELDS: FieldDef[] = [
  { key: "lastMenstrualPeriod", label: "Dernières règles", type: "date" }, { key: "expectedDeliveryDate", label: "Terme prévu", type: "date" },
  { key: "gravida", label: "Gestité", type: "number" }, { key: "parity", label: "Parité", type: "number" }, { key: "bloodGroup", label: "Groupe sanguin" },
  { key: "riskLevel", label: "Niveau de risque", options: ["Faible", "Modéré", "Élevé"] }, { key: "riskFactors", label: "Antécédents obstétricaux et facteurs de risque (FC, césariennes, complications…)", long: true },
];

const weeks = (lmp?: string | null) => (lmp ? Math.floor((Date.now() - Date.parse(lmp)) / (7 * 86_400_000)) : null);
const daysTo = (iso?: string | null) => (iso ? Math.round((Date.parse(iso) - Date.now()) / 86_400_000) : null);
const isToday = (iso: string) => new Date(iso).toDateString() === new Date().toDateString();
const stage = (episode: UnitEpisode) => episode.stage ?? "ADMITTED";

type FormState = { title: string; fields: FieldDef[]; type: string; unitId: string; episodeId?: string; patientId?: string; extra?: Record<string, unknown>; initial?: Record<string, string>; pregnancy?: Pregnancy & { unitId: string }; newPregnancyFor?: PatientSummary };

/**
 * The midwife's space over the maternity units. The mother's record
 * (pregnancy, labour, delivery, postpartum) and each newborn's own record are
 * linked by filiation and the birth event, and never merged.
 */
export default function EspaceSageFemme() {
  const { works, episodes, error, reload } = useUnitsOfKind("MATERNITY");
  const [tab, setTab] = useTab(TABS, "dashboard");
  const [form, setForm] = useForm<FormState>("OBSTETRIC_EVENT");
  const [notice, setNotice] = useState<string | null>(null);
  const [pregnancies, setPregnancies] = useState<Array<Pregnancy & { unitId: string }>>([]);
  const [events, setEvents] = useState<Array<CareEvent & { patientId?: string | null; patient?: PatientSummary; unitId: string }>>([]);
  const [delivery, setDelivery] = useState<UnitEpisode | null>(null);
  const units = useMemo(() => (works ?? []).map((work) => ({ id: work.unit.id, name: work.unit.name, role: work.unitRole })), [works]);
  const unitId = units[0]?.id ?? "";

  const loadAux = useCallback(() => {
    const from = new Date(Date.now() - 365 * 86_400_000).toISOString();
    void Promise.all(units.map((unit) => fetchPregnancies(unit.id, "ONGOING").then((rows) => rows.map((row) => ({ ...row, unitId: unit.id }))))).then((rows) => setPregnancies(rows.flat())).catch(() => undefined);
    void Promise.all(units.map((unit) => fetchUnitEvents(unit.id, { types: ["PRENATAL_VISIT", "DELIVERY", "BIRTH", "OBSTETRIC_TRIAGE", "BREASTFEEDING", "POSTPARTUM_CHECK"], from }).then((rows) => rows.map((row) => ({ ...row, unitId: unit.id }))))).then((rows) => setEvents(rows.flat())).catch(() => undefined);
  }, [units]);
  useEffect(() => { loadAux(); }, [loadAux, notice]);

  const at = (...stages: string[]) => episodes.filter((episode) => stages.includes(stage(episode)));
  const labour = at("LABOUR");
  const postpartum = at("POSTPARTUM");
  const newborns = at("NEWBORN");
  const triageToday = events.filter((event) => event.type === "OBSTETRIC_TRIAGE" && isToday(event.occurredAt));
  const urgent = triageToday.filter((event) => String(event.payload?.priority ?? "").startsWith("Rouge") || String(event.payload?.priority ?? "").startsWith("Orange"));

  const submit = async (values: Record<string, string>) => {
    if (!form) return;
    try {
      if (form.newPregnancyFor || form.pregnancy) {
        const body = { gravida: values.gravida ? Number(values.gravida) : undefined, parity: values.parity ? Number(values.parity) : undefined, riskLevel: values.riskLevel, riskFactors: values.riskFactors, bloodGroup: values.bloodGroup, lastMenstrualPeriod: values.lastMenstrualPeriod, expectedDeliveryDate: values.expectedDeliveryDate };
        if (form.pregnancy) await updatePregnancy(form.pregnancy.unitId, form.pregnancy.id, { ...body, version: form.pregnancy.version });
        else await createPregnancy(form.unitId, { ...body, patientId: form.newPregnancyFor!.id });
        setNotice("Dossier obstétrical enregistré.");
      } else {
        setNotice(await recordOn({ unitId: form.unitId, episodeId: form.episodeId, patientId: form.patientId }, form.type, form.title.split(" — ")[0], form.fields, values, form.extra, "OBSTETRIC_EVENT"));
      }
      setForm(null); void reload();
    } catch { /* reported globally */ }
  };
  const onEpisode = (episode: UnitEpisode, title: string, fields: FieldDef[], type: string) => setForm({ title: `${title} — ${patientName(episode.patient)}`, fields, type, unitId: episode.unitId, episodeId: episode.id });
  const onPatient = (patient: PatientSummary, title: string, fields: FieldDef[], type: string, extra?: Record<string, unknown>, initial?: Record<string, string>, unit = unitId) => setForm({ title: `${title} — ${patientName(patient)}`, fields, type, unitId: unit, patientId: patient.id, extra, initial });
  const row = (episode: UnitEpisode, actions: React.ReactNode, subtitle?: React.ReactNode) => <CaseRow key={episode.id} episode={episode} subtitle={txn(subtitle)} actions={writableRole(episode.unitRole) ? actions : undefined} />;

  if (works && !works.length) return <section className="p-6"><PageMeta title={tx("Sage-femme | Aulia Care")} description={tx("Espace sage-femme")} /><NoUnit kindLabel="Maternité" /></section>;

  let content: React.ReactNode = null;
  switch (tab) {
    case "dashboard":
      content = (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3 xl:grid-cols-6">
            <Stat label={tx("Grossesses suivies")} value={pregnancies.length} /><Stat label={tx("Consultations du jour")} value={events.filter((event) => event.type === "PRENATAL_VISIT" && isToday(event.occurredAt)).length} />
            <Stat label={tx("Femmes en travail")} value={labour.length} /><Stat label={tx("Accouchements du jour")} value={events.filter((event) => event.type === "DELIVERY" && isToday(event.occurredAt)).length} />
            <Stat label={tx("Urgences obstétricales")} value={urgent.length} tone={urgent.length ? "red" : undefined} /><Stat label={tx("Nouveau-nés à surveiller")} value={newborns.length} />
          </div>
          <CaseList title={tx("En travail")} episodes={labour} empty="Aucune femme en travail." render={(episode) => row(episode, <><Button small tone="secondary" onClick={() => onEpisode(episode, "Mesure de partogramme", PARTOGRAM_FIELDS, "PARTOGRAM_ENTRY")}>{tx("Partogramme")}</Button><Button small onClick={() => setDelivery(episode)}>{tx("Accouchement")}</Button></>)} />
          <Card title={tr("Triages obstétricaux du jour ({0})", triageToday.length)}>{triageToday.length ? <ul className="space-y-1 text-sm">{triageToday.map((event) => <li key={event.id}>{txn(timeLabel(event.occurredAt))} · <strong>{txn(patientName(event.patient))}</strong> · {txn(String(event.payload?.priority ?? ""))} · {txn(String(event.payload?.orientation ?? ""))}</li>)}</ul> : <Empty>{tx("Aucun triage aujourd’hui.")}</Empty>}</Card>
        </div>
      );
      break;
    case "prenatal":
      content = <Card title={tr("Grossesses suivies ({0})", pregnancies.length)}>{!pregnancies.length ? <Empty>{tx("Aucune grossesse ouverte. Ouvrez un dossier obstétrical.")}</Empty> : <ul className="space-y-2">{[...pregnancies].sort((a, b) => String(a.expectedDeliveryDate).localeCompare(String(b.expectedDeliveryDate))).map((pregnancy) => {
        const visits = events.filter((event) => event.type === "PRENATAL_VISIT" && event.patientId === pregnancy.patientId);
        const sa = weeks(pregnancy.lastMenstrualPeriod);
        return <li key={pregnancy.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3 text-sm dark:border-slate-800">
          <div><p className="font-semibold">{txn(patientName(pregnancy.patient))} {pregnancy.riskLevel === "Élevé" && <Badge tone="red">{tx("risque élevé")}</Badge>}</p>
            <p className="text-xs text-slate-500">{sa !== null ? tr("{0} SA", sa) : tx("terme non établi")} {tx("· terme prévu")} {pregnancy.expectedDeliveryDate ? txn(timeLabel(pregnancy.expectedDeliveryDate).split(" ")[0]) : "—"} {tx("· G")}{txn(pregnancy.gravida) ?? "?"}{tx("P")}{txn(pregnancy.parity) ?? "?"} · {visits.length} {tx("consultation(s), dernière")} {visits.length ? txn(timeLabel(visits[visits.length - 1].occurredAt)) : "—"}</p></div>
          <Button small onClick={() => onPatient(pregnancy.patient, "Consultation prénatale", [...PRENATAL_FIELDS, { key: "nextVisit", label: "Prochaine consultation", type: "date" }], "PRENATAL_VISIT", { pregnancyId: pregnancy.id }, sa !== null ? { gestationalAge: String(sa) } : undefined, pregnancy.unitId)}>{tx("Consultation")}</Button>
        </li>;
      })}</ul>}<p className="mt-2 text-xs text-slate-500">{tx("Le terme est prérempli d’après les dernières règles ; corrigez-le s’il a été daté autrement (échographie).")}</p></Card>;
      break;
    case "records":
      content = (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title={tx("Ouvrir un dossier obstétrical")}><PatientSearch onPick={(patient) => setForm({ title: `Nouveau dossier obstétrical — ${patientName(patient)}`, fields: PREGNANCY_FIELDS, type: "PREGNANCY", unitId, newPregnancyFor: patient })} /></Card>
          <Card title={tx("Dossiers en cours")}>{!pregnancies.length ? <Empty>{tx("Aucun.")}</Empty> : <ul className="space-y-2 text-sm">{pregnancies.map((pregnancy) => (
            <li key={pregnancy.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 p-2 dark:border-slate-800">
              <span><strong>{txn(patientName(pregnancy.patient))}</strong> {tx("· G")}{txn(pregnancy.gravida) ?? "?"}{tx("P")}{txn(pregnancy.parity) ?? "?"} · {txn(pregnancy.bloodGroup) ?? tx("groupe ?")} · {txn(pregnancy.riskFactors) ?? tx("aucun facteur de risque noté")}</span>
              <Button small tone="secondary" onClick={() => setForm({ title: `Dossier obstétrical — ${patientName(pregnancy.patient)}`, fields: PREGNANCY_FIELDS, type: "PREGNANCY", unitId: pregnancy.unitId, pregnancy, initial: Object.fromEntries(PREGNANCY_FIELDS.map((field) => [field.key, String((pregnancy as unknown as Record<string, unknown>)[field.key] ?? "").slice(0, field.type === "date" ? 10 : undefined)])) })}>{tx("Mettre à jour")}</Button>
            </li>
          ))}</ul>}</Card>
        </div>
      );
      break;
    case "triage":
      content = <Card title={tx("Triage obstétrical")}><PatientSearch onPick={(patient) => onPatient(patient, "Triage obstétrical", TRIAGE_FIELDS, "OBSTETRIC_TRIAGE")} /><p className="mt-2 text-xs text-slate-500">{tx("Critères obstétricaux propres (contractions, saignement, liquide, mouvements fœtaux, signes de danger) : distincts du tri général des urgences. La priorité est choisie par la sage-femme.")}</p></Card>;
      break;
    case "labour":
      content = <CaseList title={tx("Travail et accouchement")} episodes={[...at("ADMITTED"), ...labour]} empty="Aucune patiente admise." render={(episode) => row(episode, <>
        <Button small tone="secondary" onClick={() => onEpisode(episode, "Mesure de partogramme", PARTOGRAM_FIELDS, "PARTOGRAM_ENTRY")}>{tx("Mesure")}</Button>
        {stage(episode) === "LABOUR" && <Button small onClick={() => setDelivery(episode)}>{tx("Accouchement")}</Button>}
      </>, stage(episode) === "LABOUR" ? "En travail" : "Admise")} />;
      break;
    case "partogram":
      content = <PartogramTab episodes={labour} onMeasure={(episode) => onEpisode(episode, "Mesure de partogramme", PARTOGRAM_FIELDS, "PARTOGRAM_ENTRY")} refreshKey={notice ?? ""} />;
      break;
    case "deliveries": {
      const deliveries = events.filter((event) => event.type === "DELIVERY").sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
      content = <Card title={tr("Accouchements (12 mois : {0})", deliveries.length)}>{!deliveries.length ? <Empty>{tx("Aucun accouchement enregistré.")}</Empty> : <ul className="space-y-2 text-sm">{deliveries.slice(0, 100).map((event) => (
        <li key={event.id} className="rounded-lg border border-slate-100 p-2 dark:border-slate-800"><p className="font-semibold">{txn(patientName(event.patient))} · {txn(timeLabel(event.occurredAt))}</p><p className="text-xs text-slate-500">{txn(event.summary)} {tx("· par")} {event.author ? `${event.author.firstName ?? ""} ${event.author.lastName ?? ""}` : "—"}</p></li>
      ))}</ul>}<p className="mt-2 text-xs text-slate-500">{tx("L’enregistrement d’un accouchement crée le dossier de chaque nouveau-né, relié à celui de la mère.")}</p></Card>;
      break;
    }
    case "postpartum":
      content = <CaseList title={tx("Surveillance post-partum")} episodes={postpartum} empty="Aucune patiente en suites de couches." render={(episode) => row(episode, <Button small onClick={() => onEpisode(episode, "Surveillance post-partum", [...POSTPARTUM_FIELDS, { key: "involution", label: "Involution utérine (cm sous l’ombilic)" }, { key: "recovery", label: "Récupération maternelle" }], "POSTPARTUM_CHECK")}>{tx("Surveillance")}</Button>)} />;
      break;
    case "newborns":
      content = <CaseList title={tx("Nouveau-nés (dossiers propres)")} episodes={newborns} empty="Aucun nouveau-né en surveillance." render={(episode) => row(episode, <>
        <Button small tone="secondary" onClick={() => onEpisode(episode, "Examen du nouveau-né", NEWBORN_FIELDS, "NEWBORN_ASSESSMENT")}>{tx("Examen initial")}</Button>
        <Button small onClick={() => onEpisode(episode, "Soins néonatals", NEONATAL_FIELDS, "NEWBORN_CARE")}>{tx("Soins")}</Button>
      </>, "Dossier du nouveau-né, relié à la mère")} />;
      break;
    case "breastfeeding":
      content = <CaseList title={tx("Allaitement et accompagnement")} episodes={[...postpartum, ...newborns]} empty="Aucune mère ni nouveau-né en suites." render={(episode) => row(episode, <Button small onClick={() => onEpisode(episode, "Allaitement", BREASTFEEDING_FIELDS, "BREASTFEEDING")}>{tx("Accompagnement")}</Button>)} />;
      break;
    case "planning":
      content = <Planning pregnancies={pregnancies} events={events} />;
      break;
    case "stats":
      content = <Stats units={units} events={events} pregnancies={pregnancies.length} />;
      break;
  }

  return (
    <SpecialtyShell title={tx("Sage-femme")} subtitle={tx("Suivi prénatal, triage obstétrical, travail, partogramme, accouchement, post-partum, nouveau-nés et allaitement. Dossiers de la mère et du nouveau-né liés, jamais fusionnés.")}
      tabs={TABS.map((item) => ({ ...item, count: item.id === "triage" ? urgent.length : item.id === "labour" ? labour.length : undefined }))} tab={tab} setTab={setTab}>
      <PageMeta title={tx("Sage-femme | Aulia Care")} description={tx("Espace sage-femme")} />
      {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{txn(error)}</p>}
      {notice && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{txn(notice)}</p>}
      {txn(content)}
      {form && <FormDialog title={txn(form.title)} fields={form.fields} initial={form.initial} onClose={() => setForm(null)} onSubmit={submit} />}
      {delivery && <DeliveryDialog episode={delivery} unitId={delivery.unitId} onClose={() => setDelivery(null)} onDone={(message) => { setDelivery(null); setNotice(message); void reload(); }} />}
    </SpecialtyShell>
  );
}

function PartogramTab({ episodes, onMeasure, refreshKey }: { episodes: UnitEpisode[]; onMeasure: (episode: UnitEpisode) => void; refreshKey: string }) {
  const [selected, setSelected] = useState("");
  const episode = episodes.find((item) => item.id === selected) ?? episodes[0];
  const [entries, setEntries] = useState<CareEvent[]>([]);
  useEffect(() => {
    if (!episode) return;
    void fetchEpisode(episode.id).then((detail) => setEntries(detail.events.filter((event) => event.type === "PARTOGRAM_ENTRY" && !detail.events.some((other) => other.correctsEventId === event.id)))).catch(() => setEntries([]));
  }, [episode, refreshKey]);
  if (!episode) return <Empty>{tx("Aucune femme en travail.")}</Empty>;
  return (
    <Card title={tr("Partogramme — {0}", patientName(episode.patient))} actions={<Button small onClick={() => onMeasure(episode)}>{tx("+ Mesure")}</Button>}>
      {episodes.length > 1 && <Field label={tx("Patiente")}><select className={inputClass} value={episode.id} onChange={(e) => setSelected(e.target.value)}>{episodes.map((item) => <option key={item.id} value={item.id}>{txn(patientName(item.patient))}</option>)}</select></Field>}
      <PartogramChart entries={entries} />
      <ul className="mt-3 max-h-56 space-y-1 overflow-y-auto text-sm">{[...entries].reverse().map((event) => <li key={event.id}>{txn(timeLabel(event.occurredAt))} · {txn(event.summary)}</li>)}</ul>
      <p className="mt-2 text-xs text-slate-500">{tx("Progression du col, contractions et paramètres maternels et fœtaux dans l’ordre chronologique. Le partogramme ne décide rien : sa lecture reste un acte clinique.")}</p>
    </Card>
  );
}

function Planning({ pregnancies, events }: { pregnancies: Pregnancy[]; events: Array<CareEvent & { patientId?: string | null }> }) {
  const rows = pregnancies.flatMap((pregnancy) => {
    const visits = events.filter((event) => event.type === "PRENATAL_VISIT" && event.patientId === pregnancy.patientId);
    const next = visits.length ? String(visits[visits.length - 1].payload?.nextVisit ?? "") : "";
    return [
      next ? { at: next, label: "Consultation prénatale", patient: pregnancy.patient } : null,
      pregnancy.expectedDeliveryDate && (daysTo(pregnancy.expectedDeliveryDate) ?? 99) <= 30 ? { at: pregnancy.expectedDeliveryDate, label: "Terme prévu", patient: pregnancy.patient } : null,
    ].filter((item): item is { at: string; label: string; patient: PatientSummary } => Boolean(item));
  }).sort((a, b) => a.at.localeCompare(b.at));
  const overdue = rows.filter((item) => (daysTo(item.at) ?? 0) < 0);
  return (
    <Card title={tx("Planning et rendez-vous")}>
      {!rows.length ? <Empty>{tx("Aucun rendez-vous à venir : la date de la prochaine consultation se saisit à chaque consultation prénatale.")}</Empty> : (
        <table className="w-full text-left text-sm"><thead className="text-xs uppercase text-slate-500"><tr><th className="py-2">{tx("Date")}</th><th>{tx("Patiente")}</th><th>{tx("Rendez-vous")}</th></tr></thead>
          <tbody>{rows.map((item, index) => <tr key={index} className={`border-t border-slate-100 dark:border-slate-800 ${(daysTo(item.at) ?? 0) < 0 ? "text-rose-700" : ""}`}><td className="py-1.5">{item.at.slice(0, 10)}</td><td>{txn(patientName(item.patient))}</td><td>{txn(item.label)}{(daysTo(item.at) ?? 0) < 0 ? tx(" — dépassé") : ""}</td></tr>)}</tbody></table>
      )}
      {overdue.length > 0 && <p className="mt-2 text-xs text-rose-700">{overdue.length} {tx("rendez-vous dépassé(s) : à recontacter.")}</p>}
    </Card>
  );
}

function Stats({ units, events, pregnancies }: { units: Array<{ id: string }>; events: CareEvent[]; pregnancies: number }) {
  const [history, setHistory] = useState(0);
  useEffect(() => { void Promise.all(units.map((unit) => fetchUnitHistory(unit.id, 365))).then((rows) => setHistory(rows.flat().length)).catch(() => undefined); }, [units]);
  const deliveries = events.filter((event) => event.type === "DELIVERY");
  const cesareans = deliveries.filter((event) => String(event.payload?.mode ?? "").includes("Césarienne"));
  const complicated = deliveries.filter((event) => String(event.payload?.complications ?? "").trim());
  return (
    <div className="grid gap-3 sm:grid-cols-3 xl:grid-cols-6">
      <Stat label={tx("Grossesses suivies")} value={pregnancies} /><Stat label={tx("Accouchements (12 mois)")} value={deliveries.length} /><Stat label={tx("Naissances")} value={events.filter((event) => event.type === "BIRTH").length} />
      <Stat label={tx("Taux de césarienne")} value={deliveries.length ? `${Math.round((cesareans.length / deliveries.length) * 100)} %` : "—"} /><Stat label={tx("Accouchements compliqués")} value={complicated.length} tone={complicated.length ? "amber" : undefined} />
      <Stat label={tx("Séjours clos (12 mois)")} value={history} />
    </div>
  );
}
