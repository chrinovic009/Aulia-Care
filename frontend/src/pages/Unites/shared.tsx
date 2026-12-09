import { useEffect, useMemo, useState } from "react";
import PatientSummaryPanel from "../../components/patient/PatientSummaryPanel";
import {
  authorizeClinicalDischarge, acknowledgeTransfer, ageLabel, genderLabel, changeEpisodeStatus, changeRequestStatus, changeTaskStatus, correctCareEvent, createServiceRequest,
  decideTransfer, fetchClinicUnits, fetchImagingCatalogue, fetchLaboratoryCatalogue, fetchEpisode, fetchPatientLocation, fetchUnitHistory, KIND_LABELS, mergeProvisionalPatient, patientName, personName,
  PRIORITY_LABELS, recordCareEvent, reportTaskResult, REQUEST_STATUS_LABELS, searchCarePatients, sendTransfer, TASK_STATUS_LABELS, timeLabel,
  type CareEpisode, type CarePriority, type CareTask, type CareTransfer, type CareUnit, type CareUnitRole, type EpisodeDetail,
  type LabCatalogueItem, type PatientSummary, type ResultObservation, type ServiceRequest,
} from "../../api/careWorkflow";
import { useAuth } from "../../context/AuthContext";
import { isQueued } from "../../offline/offlineQueue";
import { Badge, Button, Card, Dialog, Empty, Field, inputClass, PriorityBadge } from "./ui";
import { appLocale, tr, tx, txn } from "../../i18n";

export const canWrite = (role: CareUnitRole) => role === "MEMBER" || role === "LEAD";

/** Generic closing outcomes; a unit can define its own in settings.outcomes. */
export const DEFAULT_OUTCOMES = [
  { code: "HOME", label: "Retour à domicile" },
  { code: "HOSPITALIZATION", label: "Hospitalisation" },
  { code: "TRANSFER_INTERNAL", label: "Transfert vers une autre unité" },
  { code: "TRANSFER_EXTERNAL", label: "Transfert vers un autre établissement" },
  { code: "LEFT_AGAINST_ADVICE", label: "Sortie contre avis" },
  { code: "LEFT_WITHOUT_BEING_SEEN", label: "Parti sans être vu" },
  { code: "DECEASED", label: "Décès" },
];

// ------------------------------------------------------------------ patient search
export function PatientSearch({ onPick, placeholder = "Nom, prénom, téléphone ou n° de dossier" }: { onPick: (patient: PatientSummary) => void; placeholder?: string }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PatientSummary[]>([]);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (query.trim().length < 2) { setResults([]); return; }
    const timer = window.setTimeout(() => {
      setLoading(true);
      searchCarePatients(query.trim()).then(setResults).catch(() => setResults([])).finally(() => setLoading(false));
    }, 300);
    return () => window.clearTimeout(timer);
  }, [query]);
  return (
    <div>
      <input className={inputClass} value={query} onChange={(event) => setQuery(event.target.value)} placeholder={txn(placeholder)} autoFocus />
      {loading && <p className="mt-2 text-xs text-slate-500">{tx("Recherche…")}</p>}
      {results.length > 0 && (
        <ul className="mt-2 max-h-64 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
          {results.map((patient) => (
            <li key={patient.id}>
              <button type="button" onClick={() => onPick(patient)} className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-aulia-mist dark:hover:bg-aulia-teal/10">
                <span className="font-semibold text-slate-800 dark:text-white">{txn(patientName(patient))}</span>
                <span className="text-xs text-slate-500">{txn([genderLabel(patient.gender), ageLabel(patient), patient.externalId, patient.phone].filter(Boolean).join(" · "))}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {!loading && query.trim().length >= 2 && !results.length && <p className="mt-2 text-xs text-slate-500">{tx("Aucun dossier trouvé. Vérifiez l’orthographe avant de créer une identité provisoire.")}</p>}
    </div>
  );
}

// ------------------------------------------------------------------ requests
/** Shared vocabulary of the request pipeline: À valider → Demandée → Acceptée → En cours → Résultat disponible → Consultée → Clôturée. */
export function requestStage(request: ServiceRequest, reviewedRequestIds: Set<string>) {
  if (request.status === "DRAFT") return { label: "À valider", tone: "amber" as const };
  if (request.status === "COMPLETED") return { label: "Clôturée", tone: "slate" as const };
  if (request.status === "REVOKED" || request.status === "ENTERED_IN_ERROR") return { label: REQUEST_STATUS_LABELS[request.status], tone: "slate" as const };
  if (reviewedRequestIds.has(request.id) || (request.events?.length ?? 0) > 0) return { label: "Consultée", tone: "green" as const };
  const task = request.tasks?.[0];
  if (task) {
    if (task.status === "READY" || task.status === "COMPLETED") return { label: "Résultat disponible", tone: "teal" as const };
    if (task.status === "IN_PROGRESS") return { label: "En cours", tone: "teal" as const };
    if (task.status === "ACCEPTED") return { label: "Acceptée", tone: "teal" as const };
    if (task.status === "REJECTED" || task.status === "FAILED") return { label: TASK_STATUS_LABELS[task.status], tone: "red" as const };
  }
  return { label: "Demandée", tone: "amber" as const };
}

export function RequestDialog({ episode, unit, onClose, onDone }: { episode: { id: string; patientId: string }; unit: CareUnit; onClose: () => void; onDone: () => void }) {
  const [units, setUnits] = useState<CareUnit[]>([]);
  const [form, setForm] = useState({ performerUnitId: "", category: "EXAMEN", code: "", label: "", reason: "", priority: "URGENT" as CarePriority, draft: false });
  const [catalogues, setCatalogues] = useState<Record<string, LabCatalogueItem[]>>({});
  useEffect(() => { void fetchClinicUnits().then((rows) => setUnits(rows.filter((item) => item.id !== unit.id))).catch(() => setUnits([])); }, [unit.id]);
  const performer = units.find((item) => item.id === form.performerUnitId);
  // Exams for the laboratory or imaging are chosen from their catalogue: it carries the billed price.
  const examKind = performer?.kind === "LABORATORY" || performer?.kind === "IMAGING" ? performer.kind : null;
  const isLab = Boolean(examKind);
  const labCatalogue = examKind ? catalogues[examKind] ?? null : null;
  useEffect(() => {
    if (!examKind || catalogues[examKind]) return;
    const load = examKind === "LABORATORY" ? fetchLaboratoryCatalogue : fetchImagingCatalogue;
    void load().then((rows) => setCatalogues((current) => ({ ...current, [examKind]: rows }))).catch(() => setCatalogues((current) => ({ ...current, [examKind]: [] })));
  }, [examKind, catalogues]);
  const ready = form.performerUnitId && form.label.trim().length >= 2 && form.code.trim();
  const submit = async () => {
    try {
      await createServiceRequest({
        patientId: episode.patientId, episodeId: episode.id, requesterUnitId: unit.id, performerUnitId: form.performerUnitId,
        category: form.category, code: form.code.trim(), label: form.label.trim(), reason: form.reason.trim() || undefined, priority: form.priority, draft: form.draft,
      });
      onDone();
    } catch { /* reported globally */ }
  };
  return (
    <Dialog title={tx("Nouvelle demande vers une autre unité")} onClose={onClose}>
      <div className="grid gap-3 md:grid-cols-2">
        <Field label={tx("Unité qui réalise")}>
          <select className={inputClass} value={form.performerUnitId} onChange={(e) => setForm({ ...form, performerUnitId: e.target.value })}>
            <option value="">{tx("Choisir…")}</option>
            {units.map((item) => <option key={item.id} value={item.id}>{txn(item.name)} · {txn(KIND_LABELS[item.kind])}</option>)}
          </select>
        </Field>
        <Field label={tx("Catégorie")}>
          <select className={inputClass} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
            <option value="EXAMEN">{tx("Examen")}</option><option value="AVIS">{tx("Avis spécialisé")}</option><option value="INTERVENTION">{tx("Intervention")}</option>
            <option value="ADMISSION">{tx("Admission / lit")}</option><option value="TRANSPORT">{tx("Transport")}</option><option value="AUTRE">{tx("Autre")}</option>
          </select>
        </Field>
        {isLab ? (
          <div className="md:col-span-2">
            <Field label={examKind === "IMAGING" ? tx("Examen (catalogue d’imagerie)") : tx("Examen (catalogue du laboratoire)")} hint={tx("Facturé au tarif du catalogue : la facture part à la caisse (ou sur l’abonnement de l’entreprise du patient), l’examen n’attend pas le paiement.")}>
              <select className={inputClass} value={form.code} onChange={(e) => { const item = labCatalogue?.find((row) => row.code === e.target.value); setForm({ ...form, code: e.target.value, label: item?.name ?? "", category: "EXAMEN" }); }}>
                <option value="">{labCatalogue === null ? tx("Chargement du catalogue…") : labCatalogue.length ? tx("Choisir un examen…") : (examKind === "IMAGING" ? tx("Catalogue vide : à compléter dans le module Imagerie") : tx("Catalogue vide : à compléter dans le module Laboratoire"))}</option>
                {(labCatalogue ?? []).map((item) => <option key={item.id} value={item.code}>{txn(item.name)} · {txn(item.code)}{item.price ? ` · ${Number(item.price).toLocaleString(appLocale())}` : ""}</option>)}
              </select>
            </Field>
          </div>
        ) : (
          <>
            <Field label={tx("Code (catalogue de l’établissement)")}><input className={inputClass} value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} placeholder={tx("Ex. AVIS-CHIR, RX-THORAX")} /></Field>
            <Field label={tx("Intitulé")}><input className={inputClass} value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} /></Field>
          </>
        )}
        <Field label={tx("Priorité")}>
          <select className={inputClass} value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value as CarePriority })}>
            {(Object.keys(PRIORITY_LABELS) as CarePriority[]).map((value) => <option key={value} value={value}>{txn(PRIORITY_LABELS[value])}</option>)}
          </select>
        </Field>
        <Field label={tx("Motif / question posée")}><input className={inputClass} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} /></Field>
      </div>
      <label className="mt-3 flex items-center gap-2 text-sm"><input type="checkbox" checked={form.draft} onChange={(e) => setForm({ ...form, draft: e.target.checked })} /> {tx("Enregistrer « à valider » par un médecin avant envoi")}</label>
      <div className="mt-4 flex justify-end gap-2"><Button tone="ghost" onClick={onClose}>{tx("Annuler")}</Button><Button disabled={!ready} onClick={() => void submit()}>{tx("Envoyer la demande")}</Button></div>
    </Dialog>
  );
}

// ------------------------------------------------------------------ transfers
export function TransferDialog({ episode, unit, onClose, onDone, preset }: {
  episode: { id: string; patientId: string }; unit: CareUnit; onClose: () => void; onDone: () => void; preset?: { toKind?: string; reason?: string };
}) {
  const [units, setUnits] = useState<CareUnit[]>([]);
  const [form, setForm] = useState({ toUnitId: "", reason: preset?.reason ?? "", observations: "", careGiven: "", medications: "", keyInformation: "" });
  useEffect(() => {
    void fetchClinicUnits().then((rows) => {
      const others = rows.filter((item) => item.id !== unit.id);
      setUnits(others);
      const match = preset?.toKind && others.find((item) => item.kind === preset.toKind);
      if (match) setForm((value) => ({ ...value, toUnitId: match.id }));
    }).catch(() => setUnits([]));
  }, [unit.id, preset?.toKind]);
  const ready = form.toUnitId && form.reason.trim().length >= 2 && (form.observations.trim() || form.keyInformation.trim());
  const submit = async () => {
    try {
      await sendTransfer({
        patientId: episode.patientId, fromUnitId: unit.id, fromEpisodeId: episode.id, toUnitId: form.toUnitId, reason: form.reason.trim(),
        summary: { observations: form.observations.trim(), careGiven: form.careGiven.trim(), medications: form.medications.trim(), keyInformation: form.keyInformation.trim() },
      });
      onDone();
    } catch { /* reported globally */ }
  };
  return (
    <Dialog title={tx("Transmission structurée vers une autre unité")} onClose={onClose}>
      <div className="grid gap-3">
        <Field label={tx("Unité destinataire")}>
          <select className={inputClass} value={form.toUnitId} onChange={(e) => setForm({ ...form, toUnitId: e.target.value })}>
            <option value="">{tx("Choisir…")}</option>
            {units.map((item) => <option key={item.id} value={item.id}>{txn(item.name)} · {txn(KIND_LABELS[item.kind])}</option>)}
          </select>
        </Field>
        <Field label={tx("Motif du transfert")}><input className={inputClass} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} /></Field>
        <Field label={tx("Situation et observations")}><textarea className={inputClass} rows={3} value={form.observations} onChange={(e) => setForm({ ...form, observations: e.target.value })} /></Field>
        <Field label={tx("Soins réalisés")}><textarea className={inputClass} rows={2} value={form.careGiven} onChange={(e) => setForm({ ...form, careGiven: e.target.value })} /></Field>
        <Field label={tx("Traitements administrés / en cours")}><textarea className={inputClass} rows={2} value={form.medications} onChange={(e) => setForm({ ...form, medications: e.target.value })} /></Field>
        <Field label={tx("Points d’attention (allergies, risques, attentes de la famille…)")}><textarea className={inputClass} rows={2} value={form.keyInformation} onChange={(e) => setForm({ ...form, keyInformation: e.target.value })} /></Field>
      </div>
      <p className="mt-2 text-xs text-slate-500">{tx("Le patient reste sous votre responsabilité tant que l’unité destinataire n’a pas accepté.")}</p>
      <div className="mt-4 flex justify-end gap-2"><Button tone="ghost" onClick={onClose}>{tx("Annuler")}</Button><Button disabled={!ready} onClick={() => void submit()}>{tx("Envoyer la transmission")}</Button></div>
    </Dialog>
  );
}

const SUMMARY_LABELS: Record<string, string> = { observations: "Observations", careGiven: "Soins réalisés", medications: "Traitements", keyInformation: "Points d’attention" };
export function TransferSummary({ summary }: { summary: Record<string, unknown> }) {
  const entries = Object.entries(summary ?? {}).filter(([, value]) => value !== null && value !== undefined && String(value).trim() !== "");
  if (!entries.length) return null;
  return (
    <dl className="mt-2 grid gap-1 text-sm">
      {entries.map(([key, value]) => (
        <div key={key}><dt className="inline font-semibold">{txn(SUMMARY_LABELS[key]) ?? txn(key)} : </dt><dd className="inline whitespace-pre-wrap">{typeof value === "object" ? txn(JSON.stringify(value)) : txn(String(value))}</dd></div>
      ))}
    </dl>
  );
}

export function IncomingTransfers({ transfers, role, onChanged, onOpenEpisode }: { transfers: CareTransfer[]; role: CareUnitRole; onChanged: () => void; onOpenEpisode?: (episodeId: string) => void }) {
  const act = async (work: () => Promise<unknown>) => { try { await work(); onChanged(); } catch { /* reported globally */ } };
  if (!transfers.length) return <Empty>{tx("Aucune transmission entrante.")}</Empty>;
  return (
    <ul className="space-y-3">
      {transfers.map((transfer) => (
        <li key={transfer.id} className="rounded-xl border border-aulia-teal/30 bg-aulia-mist/40 p-3 dark:bg-aulia-teal/5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-semibold">{txn(patientName(transfer.patient))} <span className="text-xs font-normal text-slate-500">{tx("· de")} {txn(transfer.fromUnit?.name) ?? "—"} · {txn(timeLabel(transfer.sentAt))} {tx("· par")} {txn(personName(transfer.sender))}</span></p>
            <Badge tone={transfer.status === "SENT" ? "amber" : "teal"}>{transfer.status === "SENT" ? tx("Non lue") : tx("Lue")}</Badge>
          </div>
          <p className="mt-1 text-sm"><strong>{tx("Motif :")}</strong> {txn(transfer.reason)}</p>
          <TransferSummary summary={txn(transfer.summary)} />
          {canWrite(role) && (
            <div className="mt-3 flex flex-wrap gap-2">
              {transfer.status === "SENT" && <Button small tone="secondary" onClick={() => void act(() => acknowledgeTransfer(transfer.id, transfer.version))}>{tx("Accuser réception")}</Button>}
              <Button small onClick={() => void act(async () => {
                const decided = await decideTransfer(transfer.id, { version: transfer.version, decision: "ACCEPT" });
                if (decided.toEpisodeId) onOpenEpisode?.(decided.toEpisodeId);
              })}>{tx("Accepter le patient")}</Button>
              <Button small tone="danger" onClick={() => {
                const reason = window.prompt(tx("Motif du refus (transmis à l’unité d’origine) :"));
                if (reason && reason.trim().length >= 2) void act(() => decideTransfer(transfer.id, { version: transfer.version, decision: "REJECT", reason: reason.trim() }));
              }}>{tx("Refuser")}</Button>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

// ------------------------------------------------------------------ tasks
export function TaskList({ tasks, role, onChanged }: { tasks: CareTask[]; role: CareUnitRole; onChanged: () => void }) {
  const [resultTask, setResultTask] = useState<CareTask | null>(null);
  const move = async (task: CareTask, status: CareTask["status"], askReason?: boolean) => {
    const reason = askReason ? window.prompt(tx("Motif (obligatoire) :")) : undefined;
    if (askReason && (!reason || reason.trim().length < 2)) return;
    try { await changeTaskStatus(task.id, { version: task.version, status, reason: reason?.trim() }); onChanged(); } catch { /* reported globally */ }
  };
  if (!tasks.length) return <Empty>{tx("Aucune tâche en attente.")}</Empty>;
  return (
    <ul className="divide-y divide-slate-100 dark:divide-slate-800">
      {tasks.map((task) => (
        <li key={task.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
          <div>
            <p className="font-semibold">{txn(task.title)} <PriorityBadge priority={task.priority} /></p>
            <p className="text-xs text-slate-500">{txn(patientName(task.patient))} · {txn(TASK_STATUS_LABELS[task.status])} · {task.owner ? tr("pris par {0}", personName(task.owner)) : tx("non attribuée")}{task.dueAt ? tr(" · pour {0}", timeLabel(task.dueAt)) : ""}</p>
          </div>
          {canWrite(role) && (
            <div className="flex flex-wrap gap-1">
              {["REQUESTED", "RECEIVED"].includes(task.status) && <Button small tone="secondary" onClick={() => void move(task, "ACCEPTED")}>{tx("Accepter")}</Button>}
              {["REQUESTED", "RECEIVED"].includes(task.status) && <Button small tone="ghost" onClick={() => void move(task, "REJECTED", true)}>{tx("Refuser")}</Button>}
              {["ACCEPTED", "READY"].includes(task.status) && <Button small tone="secondary" onClick={() => void move(task, "IN_PROGRESS")}>{tx("Démarrer")}</Button>}
              {task.request && ["ACCEPTED", "READY", "IN_PROGRESS"].includes(task.status) && <Button small onClick={() => setResultTask(task)}>{tx("Saisir le résultat")}</Button>}
              {task.status === "IN_PROGRESS" && !task.request && <Button small onClick={() => void move(task, "COMPLETED")}>{tx("Terminer")}</Button>}
            </div>
          )}
        </li>
      ))}
      {resultTask && <ResultDialog task={resultTask} onClose={() => setResultTask(null)} onDone={() => { setResultTask(null); onChanged(); }} />}
    </ul>
  );
}

const FLAG_LABELS: Record<string, string> = { NORMAL: "Normal", LOW: "Bas", HIGH: "Élevé", CRITICAL: "Critique", ABNORMAL: "Anormal" };

/** Result of a requested act, entered by the performing unit (values as measured; nothing is interpreted here). */
function ResultDialog({ task, onClose, onDone }: { task: CareTask; onClose: () => void; onDone: () => void }) {
  const [rows, setRows] = useState<ResultObservation[]>([{ name: "", value: "" }]);
  const [summary, setSummary] = useState("");
  const [conclusion, setConclusion] = useState("");
  const update = (index: number, patch: Partial<ResultObservation>) => setRows((items) => items.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  const observations = rows.filter((row) => row.name.trim() && row.value.trim()).map((row) => ({ ...row, name: row.name.trim(), value: row.value.trim(), unit: row.unit?.trim() || undefined, referenceRange: row.referenceRange?.trim() || undefined }));
  const submit = async () => {
    try { await reportTaskResult(task.id, { version: task.version, summary: summary.trim(), observations, conclusion: conclusion.trim() || undefined }); onDone(); } catch { /* reported globally */ }
  };
  return (
    <Dialog title={tr("Résultat — {0}", task.request?.label ?? task.title)} onClose={onClose} wide>
      <p className="mb-3 text-sm text-slate-600">{txn(patientName(task.patient))}</p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm">
          <thead className="text-xs uppercase text-slate-500"><tr><th className="p-1 text-left">{tx("Paramètre")}</th><th className="p-1 text-left">{tx("Valeur")}</th><th className="p-1 text-left">{tx("Unité")}</th><th className="p-1 text-left">{tx("Valeurs de référence")}</th><th className="p-1 text-left">{tx("Indication")}</th><th /></tr></thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={index}>
                <td className="p-1"><input className={inputClass} value={row.name} onChange={(e) => update(index, { name: e.target.value })} /></td>
                <td className="p-1"><input className={inputClass} value={row.value} onChange={(e) => update(index, { value: e.target.value })} /></td>
                <td className="p-1"><input className={inputClass} value={row.unit ?? ""} onChange={(e) => update(index, { unit: e.target.value })} /></td>
                <td className="p-1"><input className={inputClass} value={row.referenceRange ?? ""} onChange={(e) => update(index, { referenceRange: e.target.value })} placeholder={tx("Ex. 3,5 – 5,0")} /></td>
                <td className="p-1">
                  <select className={inputClass} value={row.flag ?? ""} onChange={(e) => update(index, { flag: (e.target.value || undefined) as ResultObservation["flag"] })}>
                    <option value="">—</option>{Object.entries(FLAG_LABELS).map(([value, label]) => <option key={value} value={value}>{txn(label)}</option>)}
                  </select>
                </td>
                <td className="p-1"><Button small tone="ghost" onClick={() => setRows((items) => items.filter((_, i) => i !== index))}>{tx("Retirer")}</Button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Button small tone="secondary" onClick={() => setRows((items) => [...items, { name: "", value: "" }])}>{tx("Ajouter un paramètre")}</Button>
      <div className="mt-3 grid gap-3">
        <Field label={tx("Résultat / compte rendu (obligatoire)")}><textarea className={inputClass} rows={3} value={summary} onChange={(e) => setSummary(e.target.value)} /></Field>
        <Field label={tx("Conclusion")}><textarea className={inputClass} rows={2} value={conclusion} onChange={(e) => setConclusion(e.target.value)} /></Field>
      </div>
      <p className="mt-2 text-xs text-slate-500">{tx("L’indication (bas, élevé, critique) est celle que vous constatez ; le résultat est daté, signé et notifié au demandeur. Une erreur se corrige depuis le dossier, sans effacer.")}</p>
      <div className="mt-4 flex justify-end gap-2"><Button tone="ghost" onClick={onClose}>{tx("Annuler")}</Button><Button disabled={summary.trim().length < 2} onClick={() => void submit()}>{tx("Transmettre le résultat")}</Button></div>
    </Dialog>
  );
}

// ------------------------------------------------------------------ history
export function HistoryList({ unitId, onOpen }: { unitId: string; onOpen: (episodeId: string) => void }) {
  const [days, setDays] = useState(1);
  const [rows, setRows] = useState<CareEpisode[]>([]);
  useEffect(() => { void fetchUnitHistory(unitId, days).then(setRows).catch(() => setRows([])); }, [unitId, days]);
  return (
    <Card title={tx("Prises en charge clôturées")} actions={
      <select className={`${inputClass} w-auto`} value={days} onChange={(e) => setDays(Number(e.target.value))}>
        <option value={1}>{tx("24 dernières heures")}</option><option value={7}>{tx("7 jours")}</option><option value={30}>{tx("30 jours")}</option><option value={90}>{tx("90 jours")}</option>
      </select>}>
      {!rows.length ? <Empty>{tx("Aucune prise en charge clôturée sur la période.")}</Empty> : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[700px] text-left text-sm">
            <thead className="text-xs uppercase text-slate-500"><tr><th className="p-2">{tx("Patient")}</th><th className="p-2">{tx("Arrivée")}</th><th className="p-2">{tx("Sortie")}</th><th className="p-2">{tx("Issue")}</th><th className="p-2">{tx("Responsable")}</th><th /></tr></thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-t border-slate-100 dark:border-slate-800">
                  <td className="p-2 font-semibold">{txn(patientName(row.patient))}</td>
                  <td className="p-2">{txn(timeLabel(row.startedAt ?? row.createdAt))}</td>
                  <td className="p-2">{txn(timeLabel(row.endedAt))}</td>
                  <td className="p-2">{txn(DEFAULT_OUTCOMES.find((item) => item.code === row.outcome)?.label) ?? txn(row.outcome) ?? txn(row.status)}</td>
                  <td className="p-2">{txn(personName(row.responsible))}</td>
                  <td className="p-2 text-right"><Button small tone="ghost" onClick={() => onOpen(row.id)}>{tx("Dossier")}</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

// ------------------------------------------------------------------ dossier of a stay
const EVENT_LABELS: Record<string, string> = {
  DIALYSIS_STEP: "Étape de séance", DIALYSIS_PRESCRIPTION: "Prescription de dialyse", DIALYSIS_PRE_ASSESSMENT: "Évaluation avant séance", DIALYSIS_SESSION_PARAMETERS: "Paramètres de séance",
  DIALYSIS_MONITORING: "Surveillance per-dialytique", DIALYSIS_POST_ASSESSMENT: "Évaluation après séance", DIALYSIS_INCIDENT: "Incident de dialyse", CONSUMABLE_USED: "Consommables", MACHINE_MAINTENANCE: "Maintenance générateur",
  ARRIVAL: "Arrivée", TRIAGE: "Tri", OBSERVATION: "Observation", VITALS: "Constantes", CARE_GIVEN: "Soin réalisé", MEDICATION_GIVEN: "Traitement administré",
  ORIENTATION: "Orientation", RESULT_REVIEWED: "Résultat consulté", EPISODE_OPENED: "Ouverture", EPISODE_STATUS_CHANGED: "Statut", EPISODE_UPDATED: "Mise à jour",
  EPISODE_RESPONSIBLE_CHANGED: "Responsable", IDENTITY_MERGED: "Identité confirmée", ENTERED_IN_ERROR: "Saisi en erreur", REQUEST_CREATED: "Demande",
  TRANSFER_SENT: "Transmission envoyée", TRANSFER_ACCEPTED: "Transmission acceptée", TRANSFER_REJECTED: "Transmission refusée",
  TRANSFER_RECEIVED: "Transmission lue", TRANSFER_CANCELLED: "Transmission annulée", REQUEST_SENT: "Demande envoyée", REQUEST_DRAFTED: "Demande à valider",
  MISSION_STEP: "Étape de mission", PREHOSPITAL_ASSESSMENT: "Bilan préhospitalier", RESOURCE_ENGAGED: "Moyen engagé", RESOURCE_RELEASED: "Moyen libéré",
  RESULT_REPORTED: "Résultat transmis", PREGNANCY_OPENED: "Suivi de grossesse", PREGNANCY_UPDATED: "Grossesse mise à jour", PRENATAL_VISIT: "Consultation prénatale",
  PARTOGRAM_ENTRY: "Partogramme", DELIVERY: "Accouchement", BIRTH: "Naissance", NEWBORN_REGISTERED: "Naissance", NEWBORN_ASSESSMENT: "Examen du nouveau-né",
  NEWBORN_CARE: "Soins néonatals", POSTPARTUM_CHECK: "Surveillance post-partum",
  SURGERY_SCHEDULED: "Programmation", SURGERY_STEP: "Étape opératoire", PREOP_CHECK: "Préopératoire", ANESTHESIA_RECORD: "Anesthésie", OPERATIVE_REPORT: "Compte rendu opératoire",
  CHECKLIST_ITEM: "Check-list", RECOVERY_OBSERVATION: "Réveil", POSTOP_FOLLOWUP: "Suites opératoires", IMPLANT_USED: "Implant",
  REQUEST_STATUS_CHANGED: "Demande mise à jour", TASK_STATUS_CHANGED: "Tâche mise à jour", TASK_ASSIGNED: "Tâche attribuée", VALIDATION: "Validation",
};
/** Only professional documentation can be declared erroneous; system traces cannot. */
const CORRECTABLE_EVENTS = new Set(["DIALYSIS_PRESCRIPTION", "DIALYSIS_PRE_ASSESSMENT", "DIALYSIS_SESSION_PARAMETERS", "DIALYSIS_MONITORING", "DIALYSIS_POST_ASSESSMENT", "DIALYSIS_INCIDENT", "CONSUMABLE_USED", "PREOP_CHECK", "ANESTHESIA_RECORD", "OPERATIVE_REPORT", "CHECKLIST_ITEM", "RECOVERY_OBSERVATION", "POSTOP_FOLLOWUP", "IMPLANT_USED", "PRENATAL_VISIT", "PARTOGRAM_ENTRY", "NEWBORN_ASSESSMENT", "NEWBORN_CARE", "POSTPARTUM_CHECK", "PREHOSPITAL_ASSESSMENT", "OBSERVATION", "VITALS", "CARE_GIVEN", "MEDICATION_GIVEN", "TRIAGE", "ORIENTATION", "RESULT_REVIEWED"]);
export const eventLabel = (type: string) => EVENT_LABELS[type] ?? type.replace(/_/g, " ").toLowerCase();

export function EpisodeDossier({ episodeId, unit, role, onClose, onChanged, extraActions, stageLabels }: {
  episodeId: string; unit: CareUnit; role: CareUnitRole; onClose: () => void; onChanged: () => void; stageLabels?: Record<string, string>;
  extraActions?: (detail: EpisodeDetail, reload: () => void) => React.ReactNode;
}) {
  const { currentUser } = useAuth();
  const [detail, setDetail] = useState<EpisodeDetail | null>(null);
  const [note, setNote] = useState("");
  const [noteType, setNoteType] = useState("OBSERVATION");
  const [dialog, setDialog] = useState<null | "request" | "transfer" | "merge" | "close">(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [whereabouts, setWhereabouts] = useState<string | null>(null);
  const load = () => fetchEpisode(episodeId).then(setDetail).catch(() => setNotice("Le dossier n’a pas pu être chargé."));
  useEffect(() => { void load(); }, [episodeId]); // eslint-disable-line react-hooks/exhaustive-deps
  // One answer to "where is the patient?", across the reception pathway and every care unit.
  useEffect(() => {
    if (!detail?.patientId) return;
    fetchPatientLocation(detail.patientId).then((location) => setWhereabouts(location.summary)).catch(() => setWhereabouts(null));
  }, [detail?.patientId, detail?.version]);
  const reload = () => { void load(); onChanged(); };
  const writable = canWrite(role) && detail && ["PLANNED", "IN_PROGRESS", "ON_HOLD"].includes(detail.status);
  const reviewed = useMemo(() => new Set((detail?.events ?? []).filter((event) => event.type === "RESULT_REVIEWED").map((event) => String(event.requestId ?? ""))), [detail]);
  const corrected = useMemo(() => new Set((detail?.events ?? []).map((event) => event.correctsEventId).filter(Boolean)), [detail]);

  const addNote = async () => {
    if (!detail || note.trim().length < 2) return;
    try {
      const saved = await recordCareEvent({ careUnitId: unit.id, episodeId: detail.id, type: noteType, summary: note.trim() }, `${eventLabel(noteType)} · ${patientName(detail.patient)}`);
      setNote("");
      setNotice(isQueued(saved) ? "Hors ligne : la saisie est gardée sur cet appareil et sera envoyée au retour du réseau." : null);
      reload();
    } catch { /* reported globally */ }
  };
  const retract = async (eventId: string) => {
    const reason = window.prompt(tx("Pourquoi cette saisie est-elle erronée ? (elle restera visible, barrée)"));
    if (!reason || reason.trim().length < 2) return;
    try { await correctCareEvent(eventId, { reason: reason.trim(), retract: true }); reload(); } catch { /* reported globally */ }
  };
  const markReviewed = async (request: ServiceRequest) => {
    if (!detail) return;
    try { await recordCareEvent({ careUnitId: unit.id, episodeId: detail.id, requestId: request.id, type: "RESULT_REVIEWED", summary: `Résultat consulté : ${request.label}` }, "Résultat consulté"); reload(); } catch { /* reported globally */ }
  };
  const closeRequest = async (request: ServiceRequest) => {
    try { await changeRequestStatus(request.id, { version: request.version, status: "COMPLETED" }); reload(); } catch { /* reported globally */ }
  };
  const validateDraft = async (request: ServiceRequest) => {
    try { await changeRequestStatus(request.id, { version: request.version, status: "ACTIVE" }); reload(); } catch { /* reported globally */ }
  };

  return (
    <Dialog title={detail ? `${patientName(detail.patient)} — ${unit.name}` : tx("Dossier")} onClose={onClose} wide>
      {!detail ? <p className="text-sm text-slate-500">{txn(notice) ?? tx("Chargement…")}</p> : (
        <div className="space-y-4">
          <PatientSummaryPanel patientId={detail.patientId} compact />
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <PriorityBadge priority={detail.priority} />
            <Badge>{detail.status === "IN_PROGRESS" ? tx("En cours") : txn(detail.status)}</Badge>
            {detail.stage && <Badge tone="teal">{txn(stageLabels?.[detail.stage]) ?? txn(detail.stage)}</Badge>}
            {detail.locationLabel && <Badge tone="teal">{txn(detail.locationLabel)}</Badge>}
            <span className="text-slate-500">{txn([genderLabel(detail.patient.gender), ageLabel(detail.patient)].filter(Boolean).join(" · "))} {tx("· arrivé")} {txn(timeLabel(detail.startedAt ?? detail.createdAt))} {tx("· responsable")} {txn(personName(detail.responsible))}</span>
          </div>
          {whereabouts && <p className="rounded-lg border border-aulia-teal/20 bg-aulia-mist/60 px-3 py-2 text-sm text-aulia-navy dark:bg-slate-900 dark:text-slate-200"><strong>{tx("Où est le patient :")}</strong> {txn(whereabouts)}</p>}
          {detail.patient.identityStatus === "PROVISIONAL" && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
              {tx("Identité provisoire. Dès que la personne est identifiée, rattachez ce dossier à son dossier définitif (aucun second dossier n’est créé).")}
              {writable && <span className="ml-2"><Button small tone="secondary" onClick={() => setDialog("merge")}>{tx("Identifier le patient")}</Button></span>}
            </div>
          )}
          {notice && <p className="rounded-lg bg-aulia-mist p-2 text-sm text-aulia-navy">{txn(notice)}</p>}
          {writable && (
            <div className="flex flex-wrap gap-2">
              {txn(extraActions?.(detail, reload))}
              <Button small tone="secondary" onClick={() => setDialog("request")}>{tx("Demande / examen")}</Button>
              <Button small tone="secondary" onClick={() => setDialog("transfer")}>{tx("Transmettre à une unité")}</Button>
              <Button small tone="danger" onClick={() => setDialog("close")}>{tx("Clôturer la prise en charge")}</Button>
            </div>
          )}

          {currentUser?.primaryRole === 'PHYSICIAN' && detail.status === 'COMPLETED' && <Button small onClick={async () => { try { await authorizeClinicalDischarge(detail.patientId, unit.id); setNotice('Sortie clinique autorisée. Contrôle de caisse en attente.'); reload(); } catch { /* reported globally */ } }}>{tx("Autoriser la sortie clinique globale")}</Button>}
          <div className="grid gap-4 lg:grid-cols-[3fr_2fr]">
            <Card title={tx("Chronologie")}>
              {writable && (
                <div className="mb-3 grid gap-2 md:grid-cols-[1fr_auto]">
                  <div className="flex gap-2">
                    <select className={`${inputClass} w-44`} value={noteType} onChange={(e) => setNoteType(e.target.value)}>
                      <option value="OBSERVATION">{tx("Observation")}</option><option value="CARE_GIVEN">{tx("Soin réalisé")}</option><option value="MEDICATION_GIVEN">{tx("Traitement administré")}</option><option value="VITALS">{tx("Constantes")}</option>
                    </select>
                    <input className={inputClass} value={note} onChange={(e) => setNote(e.target.value)} placeholder={tx("Ce qui a été constaté ou fait, à l’heure actuelle")} onKeyDown={(e) => { if (e.key === "Enter") void addNote(); }} />
                  </div>
                  <Button disabled={note.trim().length < 2} onClick={() => void addNote()}>{tx("Ajouter")}</Button>
                </div>
              )}
              <ol className="max-h-[50vh] space-y-2 overflow-y-auto">
                {[...detail.events].reverse().map((event) => {
                  const struck = corrected.has(event.id);
                  return (
                    <li key={event.id} className={`rounded-lg border p-2 text-sm ${struck ? "border-slate-200 opacity-60" : "border-slate-100 dark:border-slate-800"}`}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span><Badge tone={event.type === "TRIAGE" ? "red" : "slate"}>{txn(eventLabel(event.type))}</Badge> <span className="text-xs text-slate-500">{txn(timeLabel(event.occurredAt))} · {txn(personName(event.author))}{event.occurredAt.slice(0, 16) !== event.recordedAt.slice(0, 16) ? tr(" · saisi {0}", timeLabel(event.recordedAt)) : ""}</span></span>
                        {writable && !struck && !event.correctsEventId && CORRECTABLE_EVENTS.has(event.type) && (
                          <button type="button" className="text-xs text-slate-500 underline" onClick={() => void retract(event.id)}>{tx("Déclarer erronée")}</button>
                        )}
                      </div>
                      <p className={`mt-1 whitespace-pre-wrap ${struck ? "line-through" : ""}`}>{txn(event.summary)}</p>
                      {event.correctionReason && <p className="text-xs text-slate-500">{tx("Correction :")} {txn(event.correctionReason)}</p>}
                    </li>
                  );
                })}
              </ol>
            </Card>
            <div className="space-y-4">
              <Card title={tx("Demandes & examens")}>
                {!detail.requests.length ? <Empty>{tx("Aucune demande.")}</Empty> : (
                  <ul className="space-y-2 text-sm">
                    {detail.requests.map((request) => {
                      const stage = requestStage(request, reviewed);
                      return (
                        <li key={request.id} className="rounded-lg border border-slate-100 p-2 dark:border-slate-800">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold">{txn(request.label)}</span><Badge tone={stage.tone}>{txn(stage.label)}</Badge>
                          </div>
                          <p className="text-xs text-slate-500">{txn(request.performerUnit?.name)} · {txn(PRIORITY_LABELS[request.priority])} · {txn(timeLabel(request.authoredAt))}</p>
                          {detail.events.filter((event) => event.type === "RESULT_REPORTED" && event.requestId === request.id && !corrected.has(event.id)).map((event) => {
                            const observations = (event.payload?.observations as ResultObservation[] | undefined) ?? [];
                            return (
                              <div key={event.id} className="mt-2 rounded-lg bg-aulia-mist/50 p-2 text-xs dark:bg-aulia-teal/10">
                                <p className="font-semibold">{txn(event.summary)}</p>
                                {observations.length > 0 && (
                                  <table className="mt-1 w-full">
                                    <tbody>{observations.map((item, index) => (
                                      <tr key={index} className={item.flag && item.flag !== "NORMAL" ? "font-bold text-red-700 dark:text-red-300" : ""}>
                                        <td className="pr-2">{txn(item.name)}</td><td className="pr-2">{txn(item.value)} {txn(item.unit) ?? ""}</td>
                                        <td className="pr-2 text-slate-500">{txn(item.referenceRange) ?? ""}</td><td>{item.flag ? txn(FLAG_LABELS[item.flag]) : ""}</td>
                                      </tr>
                                    ))}</tbody>
                                  </table>
                                )}
                                {typeof event.payload?.conclusion === "string" && event.payload.conclusion && <p className="mt-1">{tx("Conclusion :")} {txn(event.payload.conclusion)}</p>}
                                {Boolean(event.payload?.imaging) && <p className="mt-1 text-amber-700 dark:text-amber-300">{tx("Compte rendu enregistré dans le module Imagerie · vérification par le radiologue à faire.")}</p>}
                                {Boolean(event.payload?.laboratory) && <p className="mt-1 text-amber-700 dark:text-amber-300">{tx("Résultat saisi par le laboratoire · à valider par une autre personne du laboratoire (module Laboratoire).")}</p>}
                                <p className="mt-1 text-slate-500">{txn(personName(event.author))} · {txn(timeLabel(event.occurredAt))}</p>
                              </div>
                            );
                          })}
                          {writable && (
                            <div className="mt-1 flex gap-1">
                              {request.status === "DRAFT" && <Button small tone="secondary" onClick={() => void validateDraft(request)}>{tx("Valider et envoyer")}</Button>}
                              {stage.label === "Résultat disponible" && <Button small tone="secondary" onClick={() => void markReviewed(request)}>{tx("Marquer consulté")}</Button>}
                              {stage.label === "Consultée" && <Button small tone="ghost" onClick={() => void closeRequest(request)}>{tx("Clôturer")}</Button>}
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </Card>
              {(detail.transfersOut.length > 0 || detail.transfersIn.length > 0) && (
                <Card title={tx("Transmissions")}>
                  <ul className="space-y-2 text-sm">
                    {detail.transfersIn.map((transfer) => <li key={transfer.id}>{tx("Reçu de")} <strong>{txn(transfer.fromUnit?.name)}</strong> · {txn(transfer.reason)}<TransferSummary summary={txn(transfer.summary)} /></li>)}
                    {detail.transfersOut.map((transfer) => <li key={transfer.id}>{tx("Vers")} <strong>{txn(transfer.toUnit?.name)}</strong> · {txn(transfer.status)} · {txn(transfer.reason)}</li>)}
                  </ul>
                </Card>
              )}
            </div>
          </div>
        </div>
      )}
      {detail && dialog === "request" && <RequestDialog episode={detail} unit={txn(unit)} onClose={() => setDialog(null)} onDone={() => { setDialog(null); reload(); }} />}
      {detail && dialog === "transfer" && <TransferDialog episode={detail} unit={txn(unit)} onClose={() => setDialog(null)} onDone={() => { setDialog(null); reload(); }} />}
      {detail && dialog === "merge" && <MergeDialog patient={detail.patient} onClose={() => setDialog(null)} onDone={() => { setDialog(null); reload(); }} />}
      {detail && dialog === "close" && <CloseEpisodeDialog episode={detail} unit={txn(unit)} onClose={() => setDialog(null)} onDone={() => { setDialog(null); onChanged(); onClose(); }} />}
    </Dialog>
  );
}

function MergeDialog({ patient, onClose, onDone }: { patient: PatientSummary; onClose: () => void; onDone: () => void }) {
  const [target, setTarget] = useState<PatientSummary | null>(null);
  const [reason, setReason] = useState("");
  const submit = async () => {
    if (!target) return;
    try { await mergeProvisionalPatient(patient.id, target.id, reason.trim()); onDone(); } catch { /* reported globally */ }
  };
  return (
    <Dialog title={tx("Identifier le patient")} onClose={onClose}>
      {!target ? (
        <>
          <p className="mb-2 text-sm text-slate-600">{tx("Recherchez le dossier définitif. S’il n’existe pas encore, faites-le créer par l’accueil, puis revenez ici.")}</p>
          <PatientSearch onPick={(picked) => { if (picked.id !== patient.id && picked.identityStatus !== "PROVISIONAL") setTarget(picked); }} />
        </>
      ) : (
        <div className="space-y-3 text-sm">
          <p>{tx("Rattacher")} <strong>{txn(patientName(patient))}</strong> {tx("au dossier de")} <strong>{txn(patientName(target))}</strong> ({txn([genderLabel(target.gender), ageLabel(target), target.externalId].filter(Boolean).join(" · "))}).</p>
          <Field label={tx("Comment l’identité a-t-elle été établie ? (obligatoire)")}><textarea className={inputClass} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={tx("Ex. pièce d’identité présentée par la famille")} /></Field>
          <p className="text-xs text-slate-500">{tx("La prise en charge en cours et les demandes ouvertes passent au dossier définitif ; l’historique provisoire reste consultable dans sa chronologie.")}</p>
          <div className="flex justify-end gap-2"><Button tone="ghost" onClick={() => setTarget(null)}>{tx("Changer de dossier")}</Button><Button disabled={reason.trim().length < 10} onClick={() => void submit()}>{tx("Confirmer l’identité")}</Button></div>
        </div>
      )}
    </Dialog>
  );
}

export function CloseEpisodeDialog({ episode, unit, onClose, onDone }: { episode: EpisodeDetail; unit: CareUnit; onClose: () => void; onDone: () => void }) {
  const outcomes = unit.settings?.outcomes?.length ? unit.settings.outcomes : DEFAULT_OUTCOMES;
  const [outcome, setOutcome] = useState(outcomes[0].code);
  const [summary, setSummary] = useState("");
  const required = unit.settings?.closureRequirements ?? [];
  const hasOrientation = episode.events.some((event) => event.type === "ORIENTATION");
  const needsOrientation = required.some((item) => item.eventType === "ORIENTATION") && !hasOrientation;
  const submit = async () => {
    try {
      if (needsOrientation || summary.trim()) {
        await recordCareEvent({ careUnitId: unit.id, episodeId: episode.id, type: "ORIENTATION", summary: summary.trim() || outcomes.find((item) => item.code === outcome)?.label || outcome, payload: { outcome } }, "Orientation");
      }
      const fresh = await fetchEpisode(episode.id);
      await changeEpisodeStatus(episode.id, { version: fresh.version, status: "COMPLETED", outcome });
      onDone();
    } catch { /* reported globally (missing mandatory documentation is explained by the server) */ }
  };
  return (
    <Dialog title={tx("Clôturer la prise en charge")} onClose={onClose}>
      <div className="space-y-3">
        <Field label={tx("Issue")}>
          <select className={inputClass} value={outcome} onChange={(e) => setOutcome(e.target.value)}>
            {outcomes.map((item) => <option key={item.code} value={item.code}>{txn(item.label)}</option>)}
          </select>
        </Field>
        <Field label={needsOrientation ? tx("Décision d’orientation (obligatoire)") : tx("Décision d’orientation / consignes de sortie")}>
          <textarea className={inputClass} rows={3} value={summary} onChange={(e) => setSummary(e.target.value)} />
        </Field>
        {required.length > 0 && <p className="text-xs text-slate-500">{tx("Documentation exigée par l’unité avant clôture :")} {txn(required.map((item) => item.label ?? item.eventType).join(", "))}.</p>}
        <p className="text-xs text-slate-500">{tx("Pour un transfert vers une autre unité, envoyez d’abord la transmission : la clôture se fait après son acceptation.")}</p>
        <div className="flex justify-end gap-2"><Button tone="ghost" onClick={onClose}>{tx("Annuler")}</Button><Button tone="danger" disabled={needsOrientation && summary.trim().length < 2} onClick={() => void submit()}>{tx("Clôturer")}</Button></div>
      </div>
    </Dialog>
  );
}
