import { useEffect, useMemo, useState } from "react";
import { patientName, timeLabel, type CareEvent, type PatientSummary } from "../../../api/careWorkflow";
import { fetchUnitEvents } from "../maternite/maternityApi";
import { Badge, Button, Card, Empty, Field, inputClass } from "../ui";
import { appLocale, tr, tx, txn } from "../../../i18n";

type UnitEvent = CareEvent & { patientId?: string | null; patient?: PatientSummary; episodeId?: string | null };
type Enrolled = { id: string; patientId?: string | null; patient?: PatientSummary; payload?: Record<string, unknown> | null };
export type FollowUpFieldDef = { key: string; label: string; options?: string[]; long?: boolean };

const YEAR = 365 * 86_400_000;
const num = (value: unknown) => {
  const text = String(value ?? "").replace(",", ".").replace(/[^\d.-]/g, "");
  const parsed = Number(text);
  return text !== "" && Number.isFinite(parsed) ? parsed : null;
};
const fixed = (value: number | null, digits = 1) => (value === null ? "—" : value.toLocaleString(appLocale(), { minimumFractionDigits: digits, maximumFractionDigits: digits }));
const day = (iso: string) => iso.slice(0, 10);

export const ACCESS_FIELDS: FollowUpFieldDef[] = [
  { key: "kind", label: "Type d’abord", options: ["Fistule artério-veineuse", "Greffon (pontage)", "Cathéter tunnelisé", "Cathéter temporaire"] },
  { key: "site", label: "Localisation (côté, site)" }, { key: "createdOn", label: "Date de création / pose" },
  { key: "state", label: "État", options: ["Fonctionnel", "Débit insuffisant", "Signes d’infection", "Thrombose suspectée", "Non fonctionnel"] },
  { key: "thrill", label: "Frémissement / souffle", options: ["Présent", "Diminué", "Absent", "Non applicable"] },
  { key: "observations", label: "Observations", long: true }, { key: "complications", label: "Complications et conduite tenue", long: true },
];
export const BIOLOGY_FIELDS: FollowUpFieldDef[] = [
  { key: "ureaPre", label: "Urée avant séance (mmol/L)" }, { key: "ureaPost", label: "Urée après séance (mmol/L)" }, { key: "creatinine", label: "Créatinine (µmol/L)" },
  { key: "sessionHours", label: "Durée de la séance prélevée (h)" }, { key: "ufLiters", label: "Ultrafiltration (L)" }, { key: "postWeightKg", label: "Poids après séance (kg)" },
  { key: "potassium", label: "Potassium (mmol/L)" }, { key: "hemoglobin", label: "Hémoglobine (g/dL)" }, { key: "calcium", label: "Calcium (mmol/L)" },
  { key: "phosphorus", label: "Phosphore (mmol/L)" }, { key: "albumin", label: "Albumine (g/L)" }, { key: "pth", label: "PTH (pg/mL)" },
  { key: "notes", label: "Commentaire du néphrologue", long: true },
];

/** Reduction of urea during the session, in %: (pre − post) ÷ pre. */
export const urr = (pre: unknown, post: unknown) => {
  const before = num(pre);
  const after = num(post);
  return before && after !== null && before > 0 ? Math.round(((before - after) / before) * 1000) / 10 : null;
};

/** Kt/V single pool (Daugirdas II): −ln(R − 0,008 t) + (4 − 3,5 R) × UF / P ; t en heures, UF en litres, P poids après séance. */
export const ktv = (pre: unknown, post: unknown, hours: unknown, uf: unknown, weight: unknown) => {
  const before = num(pre); const after = num(post); const t = num(hours); const ultra = num(uf) ?? 0; const w = num(weight);
  if (!before || after === null || !t || !w || before <= 0 || w <= 0) return null;
  const ratio = after / before - 0.008 * t;
  if (ratio <= 0) return null;
  return Math.round((-Math.log(ratio) + (4 - 3.5 * (after / before)) * (ultra / w)) * 100) / 100;
};

type Session = {
  key: string; date: string; preWeight: number | null; postWeight: number | null; dryWeight: number | null; preBp: string; postBp: string;
  ufAchieved: number | null; duration: number | null; condition: string; incidents: string[];
};

/** One row per session from the documented pre/post assessments, incidents and the prescription in force. */
function buildSessions(events: UnitEvent[]): Session[] {
  const prescriptions = events.filter((event) => event.type === "DIALYSIS_PRESCRIPTION").sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
  const sessions = new Map<string, Session>();
  for (const event of [...events].sort((a, b) => a.occurredAt.localeCompare(b.occurredAt))) {
    if (!["DIALYSIS_PRE_ASSESSMENT", "DIALYSIS_POST_ASSESSMENT", "DIALYSIS_INCIDENT"].includes(event.type)) continue;
    const key = event.episodeId || day(event.occurredAt);
    const inForce = [...prescriptions].reverse().find((item) => item.occurredAt <= event.occurredAt);
    const row = sessions.get(key) ?? { key, date: event.occurredAt, preWeight: null, postWeight: null, dryWeight: num(inForce?.payload?.dryWeight), preBp: "", postBp: "", ufAchieved: null, duration: null, condition: "", incidents: [] };
    const payload = event.payload ?? {};
    if (event.type === "DIALYSIS_PRE_ASSESSMENT") { row.preWeight = num(payload.weight); row.preBp = String(payload.bloodPressure ?? ""); row.date = event.occurredAt; }
    if (event.type === "DIALYSIS_POST_ASSESSMENT") { row.postWeight = num(payload.weight); row.postBp = String(payload.bloodPressure ?? ""); row.ufAchieved = num(payload.ufAchieved); row.duration = num(payload.effectiveDuration); row.condition = String(payload.condition ?? ""); }
    if (event.type === "DIALYSIS_INCIDENT") row.incidents.push(String(payload.type ?? event.summary));
    sessions.set(key, row);
  }
  return [...sessions.values()].sort((a, b) => b.date.localeCompare(a.date));
}

function WeightChart({ sessions }: { sessions: Session[] }) {
  const points = [...sessions].reverse().filter((row) => row.preWeight !== null || row.postWeight !== null).slice(-24);
  if (points.length < 2) return null;
  const values = points.flatMap((row) => [row.preWeight, row.postWeight, row.dryWeight]).filter((value): value is number => value !== null);
  const min = Math.floor(Math.min(...values) - 1);
  const max = Math.ceil(Math.max(...values) + 1);
  const width = 640;
  const height = 180;
  const x = (index: number) => 40 + (index * (width - 60)) / (points.length - 1);
  const y = (value: number) => 10 + ((max - value) * (height - 40)) / (max - min || 1);
  const line = (pick: (row: Session) => number | null) => points.map((row, index) => (pick(row) === null ? null : `${x(index)},${y(pick(row)!)}`)).filter(Boolean).join(" ");
  return (
    <figure className="mt-3">
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full" role="img" aria-label={tx("Poids avant, après séance et poids sec")}>
        {[min, (min + max) / 2, max].map((tick) => <g key={tick}><line x1={40} x2={width - 20} y1={y(tick)} y2={y(tick)} stroke="currentColor" className="text-slate-200 dark:text-slate-800" /><text x={34} y={y(tick) + 4} textAnchor="end" fontSize={10} fill="currentColor" className="text-slate-500">{txn(fixed(tick, 0))}</text></g>)}
        <polyline points={line((row) => row.dryWeight)} fill="none" stroke="#64748b" strokeDasharray="4 4" strokeWidth={1.5} />
        <polyline points={line((row) => row.preWeight)} fill="none" stroke="#e11d48" strokeWidth={2} />
        <polyline points={line((row) => row.postWeight)} fill="none" stroke="#0d9488" strokeWidth={2} />
        {points.map((row, index) => <text key={row.key} x={x(index)} y={height - 8} textAnchor="middle" fontSize={9} fill="currentColor" className="text-slate-500">{txn(new Date(row.date).toLocaleDateString(appLocale(), { day: "2-digit", month: "2-digit" }))}</text>)}
      </svg>
      <figcaption className="flex flex-wrap gap-4 text-xs text-slate-500"><span className="text-rose-600">{tx("— Poids avant")}</span><span className="text-teal-600">{tx("— Poids après")}</span><span>{tx("- - Poids sec prescrit")}</span></figcaption>
    </figure>
  );
}

/**
 * Longitudinal follow-up of a dialysis patient: the patient is never a new
 * patient at each session. Weight before/after against the dry weight,
 * blood pressure, tolerance, incidents and the biology over time — only
 * what the team documented, nothing estimated.
 */
export function Longitudinal({ unitId, patients }: { unitId: string; patients: Enrolled[] }) {
  const [patientId, setPatientId] = useState("");
  const [events, setEvents] = useState<UnitEvent[]>([]);
  useEffect(() => {
    if (!patientId) { setEvents([]); return; }
    void fetchUnitEvents(unitId, { types: ["DIALYSIS_PRESCRIPTION", "DIALYSIS_PRE_ASSESSMENT", "DIALYSIS_POST_ASSESSMENT", "DIALYSIS_INCIDENT", "DIALYSIS_BIOLOGY", "DIALYSIS_ACCESS"], patientId, from: new Date(Date.now() - YEAR).toISOString() })
      .then((rows) => setEvents(rows as UnitEvent[])).catch(() => setEvents([]));
  }, [unitId, patientId]);
  const sessions = useMemo(() => buildSessions(events), [events]);
  const biology = events.filter((event) => event.type === "DIALYSIS_BIOLOGY").sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
  const access = events.filter((event) => event.type === "DIALYSIS_ACCESS").sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))[0];
  const last = sessions.slice(0, 12);
  const gains = last.map((row, index) => (row.preWeight !== null && last[index + 1]?.postWeight != null ? row.preWeight - last[index + 1].postWeight! : null)).filter((value): value is number => value !== null);
  const meanGain = gains.length ? gains.reduce((sum, value) => sum + value, 0) / gains.length : null;
  const incidentCount = last.reduce((sum, row) => sum + row.incidents.length, 0);
  return (
    <Card title={tx("Suivi longitudinal")}>
      <Field label={tx("Patient dialysé")}><select className={inputClass} value={patientId} onChange={(e) => setPatientId(e.target.value)}><option value="">{tx("Choisir…")}</option>{patients.map((item) => <option key={item.id} value={item.patientId ?? ""}>{txn(patientName(item.patient))}</option>)}</select></Field>
      {patientId && (!sessions.length && !biology.length ? <Empty>{tx("Aucune séance documentée sur 12 mois.")}</Empty> : (
        <div className="mt-3 space-y-4">
          <div className="grid gap-2 text-sm sm:grid-cols-4">
            <p className="rounded-lg border border-slate-200 p-2 dark:border-slate-800">{tx("Séances documentées (12 mois) :")} <strong>{sessions.length}</strong></p>
            <p className="rounded-lg border border-slate-200 p-2 dark:border-slate-800">{tx("Prise de poids moyenne entre séances :")} <strong>{txn(fixed(meanGain))} {tx("kg")}</strong></p>
            <p className="rounded-lg border border-slate-200 p-2 dark:border-slate-800">{tx("Incidents (12 dernières séances) :")} <strong>{txn(incidentCount)}</strong></p>
            <p className="rounded-lg border border-slate-200 p-2 dark:border-slate-800">{tx("Abord :")} <strong>{access ? `${String(access.payload?.kind ?? "")} — ${String(access.payload?.state ?? "")}` : tx("non documenté")}</strong></p>
          </div>
          <WeightChart sessions={sessions} />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-sm">
              <thead className="text-xs uppercase text-slate-500"><tr><th className="py-2">{tx("Séance")}</th><th>{tx("Poids avant")}</th><th>{tx("Poids après")}</th><th>{tx("Perdu")}</th><th>{tx("Écart au poids sec")}</th><th>{tx("TA avant → après")}</th><th>{tx("UF réalisée")}</th><th>{tx("Durée")}</th><th>{tx("Tolérance / incidents")}</th></tr></thead>
              <tbody>{sessions.map((row) => {
                const lost = row.preWeight !== null && row.postWeight !== null ? row.preWeight - row.postWeight : null;
                const gap = row.postWeight !== null && row.dryWeight !== null ? row.postWeight - row.dryWeight : null;
                return (
                  <tr key={row.key} className="border-t border-slate-100 dark:border-slate-800">
                    <td className="py-1.5">{txn(timeLabel(row.date))}</td><td>{txn(fixed(row.preWeight))} {tx("kg")}</td><td>{txn(fixed(row.postWeight))} {tx("kg")}</td><td>{txn(fixed(lost))} {tx("kg")}</td>
                    <td className={gap !== null && Math.abs(gap) > 0.5 ? "font-semibold text-amber-700" : ""}>{gap === null ? "—" : tr("{0}{1} kg", gap > 0 ? "+" : "", fixed(gap))}</td>
                    <td>{txn(row.preBp) || "—"} → {txn(row.postBp) || "—"}</td><td>{row.ufAchieved === null ? "—" : tr("{0} ml", row.ufAchieved)}</td><td>{row.duration === null ? "—" : tr("{0} min", row.duration)}</td>
                    <td>{txn(row.condition)}{row.incidents.map((incident, index) => <Badge key={`${incident}-${index}`} tone="amber">{txn(incident)}</Badge>)}</td>
                  </tr>
                );
              })}</tbody>
            </table>
          </div>
          {biology.length > 0 && <BiologyTable rows={biology} />}
          <p className="text-xs text-slate-500">{tx("Écart au poids sec : poids après séance − poids sec de la prescription en vigueur ce jour-là (signalé au-delà de 0,5 kg). Aucune donnée n’est estimée.")}</p>
        </div>
      ))}
    </Card>
  );
}

function BiologyTable({ rows }: { rows: UnitEvent[] }) {
  const columns: Array<[string, string]> = [["potassium", "K"], ["hemoglobin", "Hb"], ["calcium", "Ca"], ["phosphorus", "P"], ["albumin", "Albumine"], ["pth", "PTH"]];
  return (
    <div className="overflow-x-auto">
      <p className="mb-1 text-sm font-semibold">{tx("Évolution biologique")}</p>
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead className="text-xs uppercase text-slate-500"><tr><th className="py-2">{tx("Bilan")}</th><th>{tx("Urée avant → après")}</th><th>{tx("Réduction de l’urée")}</th><th>{tx("Kt/V")}</th>{columns.map(([, label]) => <th key={label}>{txn(label)}</th>)}</tr></thead>
        <tbody>{rows.map((row) => {
          const payload = row.payload ?? {};
          const reduction = urr(payload.ureaPre, payload.ureaPost);
          const adequacy = ktv(payload.ureaPre, payload.ureaPost, payload.sessionHours, payload.ufLiters, payload.postWeightKg);
          return (
            <tr key={row.id} className="border-t border-slate-100 dark:border-slate-800">
              <td className="py-1.5">{txn(timeLabel(row.occurredAt))}</td><td>{txn(String(payload.ureaPre ?? "—"))} → {txn(String(payload.ureaPost ?? "—"))}</td>
              <td className={reduction !== null && reduction < 65 ? "font-semibold text-amber-700" : ""}>{reduction === null ? "—" : `${fixed(reduction)} %`}</td>
              <td className={adequacy !== null && adequacy < 1.2 ? "font-semibold text-amber-700" : ""}>{adequacy === null ? "—" : txn(String(adequacy).replace(".", ","))}</td>
              {columns.map(([key]) => <td key={key}>{txn(String(payload[key] ?? "—"))}</td>)}
            </tr>
          );
        })}</tbody>
      </table>
      <p className="mt-1 text-xs text-slate-500">{tx("Réduction de l’urée = (urée avant − urée après) ÷ urée avant ; signalée sous 65 %. Kt/V (Daugirdas II, si durée, ultrafiltration et poids après séance sont saisis) signalé sous 1,2. Seuils usuels d’une dialyse adéquate, à interpréter par le néphrologue.")}</p>
    </div>
  );
}

/** Vascular access of each patient: latest documented state, with its history. */
export function VascularAccess({ unitId, patients, writable, onDocument, refreshKey }: { unitId: string; patients: Enrolled[]; writable: boolean; onDocument: (patient: Enrolled) => void; refreshKey: string }) {
  const [events, setEvents] = useState<UnitEvent[]>([]);
  useEffect(() => {
    void fetchUnitEvents(unitId, { types: ["DIALYSIS_ACCESS"], from: new Date(Date.now() - 5 * YEAR).toISOString() }).then((rows) => setEvents(rows as UnitEvent[])).catch(() => setEvents([]));
  }, [unitId, refreshKey]);
  const alert = (state: unknown) => Boolean(state) && state !== "Fonctionnel";
  return (
    <Card title={tx("Accès vasculaires")}>
      {!patients.length ? <Empty>{tx("Aucun patient inscrit.")}</Empty> : (
        <ul className="space-y-2">{patients.map((item) => {
          const history = events.filter((event) => event.patientId === item.patientId).sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
          const latest = history[0];
          return (
            <li key={item.id} className="rounded-xl border border-slate-200 p-3 text-sm dark:border-slate-800">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-semibold">{txn(patientName(item.patient))} {latest && alert(txn(latest.payload?.state)) && <Badge tone="red">{txn(String(latest.payload?.state))}</Badge>}</p>
                  <p className="text-xs text-slate-500">{latest ? txn([latest.payload?.kind, latest.payload?.site, latest.payload?.createdOn ? `créé le ${String(latest.payload.createdOn)}` : null, latest.payload?.state, `vu le ${timeLabel(latest.occurredAt)}`].filter(Boolean).join(" · ")) : tr("Abord prescrit : {0} — pas encore d’examen documenté", String(item.payload?.access ?? "non précisé"))}</p>
                  {latest?.payload?.complications ? <p className="mt-1 text-xs text-amber-700">{tx("Complications :")} {txn(String(latest.payload.complications))}</p> : null}
                </div>
                {writable && <Button small tone="secondary" onClick={() => onDocument(item)}>{tx("Examiner l’abord")}</Button>}
              </div>
              {history.length > 1 && <details className="mt-1 text-xs text-slate-500"><summary>{tx("Historique (")}{history.length})</summary><ul className="mt-1 space-y-0.5">{history.slice(1).map((event) => <li key={event.id}>{txn(timeLabel(event.occurredAt))} · {txn(event.summary)}</li>)}</ul></details>}
            </li>
          );
        })}</ul>
      )}
    </Card>
  );
}

/** Pre or post assessments of today's sessions, compared with the prescription for the post assessment. */
export function AssessmentBoard({ kind, sessions, prescriptions, renderRow }: {
  kind: "pre" | "post";
  sessions: Array<{ id: string; patientId: string; stage?: string | null }>;
  prescriptions: Enrolled[];
  renderRow: (sessionId: string, note: string | null) => React.ReactNode;
}) {
  const stages = kind === "pre" ? ["ARRIVAL", "PRE_WEIGHT", "PRE_ASSESSMENT", "ACCESS_CHECK"] : ["END", "DISCONNECTION", "POST_ASSESSMENT", "CLOSURE"];
  const due = sessions.filter((session) => stages.includes(session.stage ?? "ARRIVAL"));
  return (
    <Card title={kind === "pre" ? tx("Évaluation pré-dialyse") : tx("Bilan post-dialyse")}>
      {!due.length ? <Empty>{kind === "pre" ? tx("Aucun patient à évaluer avant séance.") : tx("Aucune séance à clôturer.")}</Empty> : (
        <ul className="space-y-2">{due.map((session) => {
          const rx = prescriptions.find((item) => item.patientId === session.patientId);
          const note = rx ? [rx.payload?.dryWeight ? `Poids sec prescrit : ${String(rx.payload.dryWeight)} kg` : null, rx.payload?.durationMinutes ? `durée prescrite : ${String(rx.payload.durationMinutes)} min` : null].filter(Boolean).join(" · ") : null;
          return renderRow(session.id, note);
        })}</ul>
      )}
      <p className="mt-2 text-xs text-slate-500">{kind === "pre" ? tx("Poids, tension, fréquence cardiaque, température, œdèmes, état général et symptômes avant le branchement.") : tx("Poids, tension, tolérance et bilan hydrique, comparés au poids sec et à la durée prescrits.")}</p>
    </Card>
  );
}
