import { useCallback, useEffect, useState } from "react";
import { AlertOctagon, MessageSquareWarning, RefreshCw, Smile } from "lucide-react";
import PageMeta from "../../components/common/PageMeta";
import { AdminPageShell, Panel, StatCard } from "../Administration/adminUi";
import { apiFetch } from "../../config/api";
import { useAuth } from "../../context/AuthContext";
import { PatientSearch } from "../Unites/shared";
import { btn, day, errorText, ghost, input, post, when } from "../Logistique/ui";

type Reference = { eventTypes: Record<string, string>; severities: Record<string, string>; channels: string[]; categories: string[]; satisfactionItems: Record<string, string> };
type Action = { id: string; description: string; owner: string; dueAt: string; status: string; evidence: string | null };
type Event = { id: string; number: string; type: string; severity: number; occurredAt: string; location: string | null; description: string; anonymous: boolean; status: string; analysisBy: string; rootCauses: string | null; analysisLate: boolean; actionsLate: number; actions: Action[]; patient: { firstName: string; lastName: string } | null };
type Complaint = { id: string; number: string; complainantName: string; category: string; channel: string; description: string; status: string; receivedAt: string; answerBy: string; acknowledgedAt: string | null; response: string | null; outcome: string | null; late: boolean };
type Dashboard = { events: { total: number; serious: number; open: number; analysisLate: number }; complaints: { total: number; open: number; answered: number; answeredInTime: number }; satisfaction: { responses: number; nps: number | null; averages: Record<string, number | null> } };
type Picked = { id: string; firstName: string; lastName: string };
const STATUS: Record<string, string> = { DECLARE: "Déclaré", EN_ANALYSE: "En analyse", ACTIONS_EN_COURS: "Actions en cours", CLOS: "Clos", RECUE: "Reçue", EN_TRAITEMENT: "En traitement", CLOTUREE: "Clôturée" };
const label = (code: string) => code.replace(/_/g, " ").toLowerCase();

/** Sécurité et expérience du patient : événements indésirables, plaintes, satisfaction. */
export default function SecuritePatient() {
  const { currentUser } = useAuth();
  const quality = ["MEDICAL_DIRECTOR", "ADMIN", "SUPER_ADMIN"].includes(currentUser?.primaryRole ?? "");
  const [tab, setTab] = useState<"events" | "complaints" | "survey">("events");
  const [ref, setRef] = useState<Reference | null>(null);
  const [events, setEvents] = useState<Event[]>([]);
  const [complaints, setComplaints] = useState<Complaint[]>([]);
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [eventPatient, setEventPatient] = useState<Picked | null>(null);
  const [ev, setEv] = useState({ type: "CHUTE", severity: "2", occurredAt: "", location: "", description: "", immediateActions: "", anonymous: false });
  const [cp, setCp] = useState({ complainantName: "", complainantPhone: "", relation: "", channel: "ORALE", category: "ACCUEIL", service: "", description: "" });
  const [sv, setSv] = useState<Record<string, string>>({});
  const [survey, setSurvey] = useState({ context: "CONSULTATION", recommendation: "", comment: "" });
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [r, e, c] = await Promise.all([apiFetch<Reference>("/patient-safety/reference"), apiFetch<Event[]>("/patient-safety/events"), apiFetch<Complaint[]>("/patient-safety/complaints")]);
      setRef(r); setEvents(e); setComplaints(c);
      if (quality) setDashboard(await apiFetch<Dashboard>("/patient-safety/dashboard"));
      setError(null);
    } catch (caught) { setError(errorText(caught, "Chargement impossible.")); }
  }, [quality]);
  useEffect(() => { void load(); }, [load]);
  const act = async (work: () => Promise<unknown>, done: string) => { try { await work(); setMessage(done); setError(null); await load(); return true; } catch (caught) { setError(errorText(caught, "Action impossible.")); return false; } };
  const ask = (question: string) => window.prompt(question)?.trim() || null;

  return (
    <AdminPageShell title="Sécurité et expérience du patient" subtitle="Déclarer un événement indésirable (même anonymement), suivre l’analyse des causes et les actions correctives ; enregistrer les plaintes et y répondre dans les délais ; mesurer la satisfaction."
      actions={<button className={ghost} onClick={() => void load()}><RefreshCw size={16} /></button>}>
      <PageMeta title="Sécurité du patient" description="Événements indésirables, plaintes, satisfaction" />
      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {message && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">{message}</p>}
      {dashboard && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard icon={<AlertOctagon size={18} />} tone="red" label="Événements graves (90 j)" value={dashboard.events.serious} hint={`${dashboard.events.total} déclarés · ${dashboard.events.open} ouverts`} />
          <StatCard icon={<AlertOctagon size={18} />} tone="amber" label="Analyses en retard" value={dashboard.events.analysisLate} />
          <StatCard icon={<MessageSquareWarning size={18} />} label="Plaintes ouvertes" value={dashboard.complaints.open} hint={`${dashboard.complaints.answeredInTime}/${dashboard.complaints.answered} répondues dans les 15 jours`} />
          <StatCard icon={<Smile size={18} />} tone="green" label="Recommandation (NPS)" value={dashboard.satisfaction.nps ?? "—"} hint={`${dashboard.satisfaction.responses} questionnaires`} />
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <button className={tab === "events" ? btn : ghost} onClick={() => setTab("events")}><AlertOctagon size={16} /> Événements indésirables</button>
        <button className={tab === "complaints" ? btn : ghost} onClick={() => setTab("complaints")}><MessageSquareWarning size={16} /> Plaintes</button>
        <button className={tab === "survey" ? btn : ghost} onClick={() => setTab("survey")}><Smile size={16} /> Satisfaction</button>
      </div>

      {tab === "events" && ref && (
        <>
          <Panel title="Déclarer un événement indésirable" subtitle="Déclarer n’est pas dénoncer : l’objectif est de comprendre et d’éviter que cela se reproduise.">
            <div className="grid gap-2 sm:grid-cols-3">
              <select className={input} value={ev.type} onChange={(e) => setEv({ ...ev, type: e.target.value })}>{Object.entries(ref.eventTypes).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
              <select className={input} value={ev.severity} onChange={(e) => setEv({ ...ev, severity: e.target.value })}>{Object.entries(ref.severities).map(([k, v]) => <option key={k} value={k}>{k} — {v}</option>)}</select>
              <input className={input} type="datetime-local" value={ev.occurredAt} onChange={(e) => setEv({ ...ev, occurredAt: e.target.value })} />
              <input className={input} placeholder="Lieu (service, chambre…)" value={ev.location} onChange={(e) => setEv({ ...ev, location: e.target.value })} />
              <div className="sm:col-span-2">{eventPatient ? <p className="text-sm">Patient concerné : <b>{eventPatient.lastName} {eventPatient.firstName}</b> <button className="underline" onClick={() => setEventPatient(null)}>retirer</button></p> : <PatientSearch onPick={(p) => setEventPatient(p)} placeholder="Patient concerné (facultatif)" />}</div>
              <textarea className={`${input} h-24 sm:col-span-3`} placeholder="Ce qui s’est passé, les faits" value={ev.description} onChange={(e) => setEv({ ...ev, description: e.target.value })} />
              <textarea className={`${input} h-16 sm:col-span-3`} placeholder="Mesures prises immédiatement" value={ev.immediateActions} onChange={(e) => setEv({ ...ev, immediateActions: e.target.value })} />
            </div>
            <label className="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={ev.anonymous} onChange={(e) => setEv({ ...ev, anonymous: e.target.checked })} /> Déclaration anonyme (votre nom n’est enregistré nulle part)</label>
            <button className={`${btn} mt-2`} onClick={() => void act(() => post("/patient-safety/events", { ...ev, severity: Number(ev.severity), occurredAt: ev.occurredAt ? new Date(ev.occurredAt).toISOString() : undefined, patientId: eventPatient?.id }), "Merci, l’événement est transmis à la cellule qualité.").then((ok) => { if (ok) { setEv({ ...ev, description: "", immediateActions: "", location: "" }); setEventPatient(null); } })}>Déclarer</button>
          </Panel>
          <Panel title={quality ? "Événements déclarés" : "Mes déclarations (nominatives)"}>
            {events.map((event) => (
              <div key={event.id} className={`mb-3 rounded-lg border p-3 text-sm ${event.severity >= 4 ? "border-red-300" : "border-slate-200 dark:border-slate-700"}`}>
                <div className="flex flex-wrap justify-between gap-2"><b>{event.number} · {ref.eventTypes[event.type]} · gravité {event.severity}</b><span>{STATUS[event.status]}{event.analysisLate ? " · analyse en retard" : ""}{event.actionsLate ? ` · ${event.actionsLate} action(s) en retard` : ""}</span></div>
                <p className="text-xs text-slate-500">{when(event.occurredAt)}{event.location ? ` · ${event.location}` : ""}{event.patient ? ` · ${event.patient.lastName} ${event.patient.firstName}` : ""}{event.anonymous ? " · anonyme" : ""} · analyse avant le {day(event.analysisBy)}</p>
                <p className="mt-1">{event.description}</p>
                {event.rootCauses && <p className="mt-1"><b>Causes :</b> {event.rootCauses}</p>}
                {event.actions.map((a) => <p key={a.id} className="mt-1">• {a.description} — {a.owner}, avant le {day(a.dueAt)} : {a.status === "FAIT" ? `fait (${a.evidence})` : "à faire"} {quality && a.status !== "FAIT" && <button className="underline" onClick={() => { const proof = ask("Preuve de réalisation :"); if (proof) void act(() => post(`/patient-safety/actions/${a.id}/done`, { evidence: proof }), "Action réalisée."); }}>marquer fait</button>}</p>)}
                {quality && event.status !== "CLOS" && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button className={ghost} onClick={() => { const causes = ask("Causes identifiées (méthode ALARM : patient, tâche, individu, équipe, environnement, organisation) :"); if (causes) void act(() => post(`/patient-safety/events/${event.id}/analysis`, { rootCauses: causes, analysisMethod: "ALARM" }), "Analyse enregistrée."); }}>Analyser</button>
                    <button className={ghost} onClick={() => { const description = ask("Action corrective :"); const owner = description && ask("Responsable :"); const due = owner && ask("Échéance (AAAA-MM-JJ) :"); if (description && owner && due) void act(() => post(`/patient-safety/events/${event.id}/actions`, { description, owner, dueAt: due }), "Action ajoutée."); }}>Ajouter une action</button>
                    <button className={ghost} onClick={() => { const note = ask("Note de clôture :"); if (note) void act(() => post(`/patient-safety/events/${event.id}/close`, { note }), "Événement clos."); }}>Clore</button>
                  </div>
                )}
              </div>
            ))}
            {!events.length && <p className="text-sm text-slate-500">Aucun événement.</p>}
          </Panel>
        </>
      )}

      {tab === "complaints" && ref && (
        <>
          <Panel title="Enregistrer une plainte" subtitle="Accusé de réception sous 2 jours ouvrés, réponse sous 15 jours.">
            <div className="grid gap-2 sm:grid-cols-4">
              <input className={input} placeholder="Nom du plaignant" value={cp.complainantName} onChange={(e) => setCp({ ...cp, complainantName: e.target.value })} />
              <input className={input} placeholder="Téléphone" value={cp.complainantPhone} onChange={(e) => setCp({ ...cp, complainantPhone: e.target.value })} />
              <input className={input} placeholder="Lien avec le patient" value={cp.relation} onChange={(e) => setCp({ ...cp, relation: e.target.value })} />
              <input className={input} placeholder="Service concerné" value={cp.service} onChange={(e) => setCp({ ...cp, service: e.target.value })} />
              <select className={input} value={cp.channel} onChange={(e) => setCp({ ...cp, channel: e.target.value })}>{ref.channels.map((c) => <option key={c} value={c}>{label(c)}</option>)}</select>
              <select className={input} value={cp.category} onChange={(e) => setCp({ ...cp, category: e.target.value })}>{ref.categories.map((c) => <option key={c} value={c}>{label(c)}</option>)}</select>
              <textarea className={`${input} h-20 sm:col-span-4`} placeholder="Objet de la plainte" value={cp.description} onChange={(e) => setCp({ ...cp, description: e.target.value })} />
            </div>
            <button className={`${btn} mt-2`} onClick={() => void act(() => post("/patient-safety/complaints", cp), "Plainte enregistrée.").then((ok) => ok && setCp({ ...cp, complainantName: "", complainantPhone: "", description: "" }))}>Enregistrer</button>
          </Panel>
          <Panel title="Plaintes">
            {complaints.map((c) => (
              <div key={c.id} className={`mb-2 rounded-lg border p-3 text-sm ${c.late ? "border-red-300" : "border-slate-200 dark:border-slate-700"}`}>
                <div className="flex flex-wrap justify-between gap-2"><b>{c.number} · {c.complainantName} · {label(c.category)}</b><span>{STATUS[c.status]}{c.late ? " · en retard" : ""} · réponse avant le {day(c.answerBy)}</span></div>
                <p className="mt-1">{c.description}</p>
                {c.response && <p className="mt-1"><b>Réponse ({label(c.outcome ?? "")}) :</b> {c.response}</p>}
                {quality && c.status !== "CLOTUREE" && (
                  <div className="mt-2 flex gap-2">
                    {!c.acknowledgedAt && <button className={ghost} onClick={() => void act(() => post(`/patient-safety/complaints/${c.id}/acknowledge`), "Accusé de réception enregistré.")}>Accuser réception</button>}
                    <button className={ghost} onClick={() => { const response = ask("Réponse apportée au plaignant :"); const outcome = response && ask("Conclusion : FONDEE, PARTIELLEMENT_FONDEE ou NON_FONDEE"); if (response && outcome) void act(() => post(`/patient-safety/complaints/${c.id}/answer`, { response, outcome: outcome.toUpperCase(), createEvent: outcome.toUpperCase() !== "NON_FONDEE" && window.confirm("Ouvrir aussi un événement indésirable pour en analyser les causes ?") }), "Plainte clôturée."); }}>Répondre</button>
                  </div>
                )}
              </div>
            ))}
            {!complaints.length && <p className="text-sm text-slate-500">Aucune plainte.</p>}
          </Panel>
        </>
      )}

      {tab === "survey" && ref && (
        <Panel title="Questionnaire de satisfaction" subtitle="À remplir avec le patient ou à lui tendre sur la tablette.">
          <select className={`${input} mb-3 sm:w-64`} value={survey.context} onChange={(e) => setSurvey({ ...survey, context: e.target.value })}>{["CONSULTATION", "HOSPITALISATION", "URGENCES", "MATERNITE", "EXAMENS", "AUTRE"].map((c) => <option key={c} value={c}>{label(c)}</option>)}</select>
          <div className="space-y-2">
            {Object.entries(ref.satisfactionItems).map(([key, title]) => (
              <div key={key} className="flex flex-wrap items-center gap-2 text-sm"><span className="w-48">{title}</span>{[1, 2, 3, 4, 5].map((n) => <button key={n} className={sv[key] === String(n) ? btn : ghost} onClick={() => setSv({ ...sv, [key]: String(n) })}>{"★".repeat(n)}</button>)}</div>
            ))}
            <div className="flex flex-wrap items-center gap-1 text-sm"><span className="w-48">Recommanderiez-vous l’établissement ? (0-10)</span>{Array.from({ length: 11 }, (_, n) => <button key={n} className={survey.recommendation === String(n) ? btn : ghost} onClick={() => setSurvey({ ...survey, recommendation: String(n) })}>{n}</button>)}</div>
            <textarea className={`${input} h-16`} placeholder="Commentaire" value={survey.comment} onChange={(e) => setSurvey({ ...survey, comment: e.target.value })} />
          </div>
          <button className={`${btn} mt-2`} onClick={() => void act(() => post("/patient-safety/surveys", { ...survey, recommendation: Number(survey.recommendation), answers: sv }), "Merci pour votre avis.").then((ok) => { if (ok) { setSv({}); setSurvey({ ...survey, recommendation: "", comment: "" }); } })}>Envoyer</button>
          {dashboard && <p className="mt-3 text-sm text-slate-600">Moyennes : {Object.entries(dashboard.satisfaction.averages).filter(([, v]) => v !== null).map(([k, v]) => `${ref.satisfactionItems[k]} ${v}/5`).join(" · ") || "pas encore de réponse"}</p>}
        </Panel>
      )}
    </AdminPageShell>
  );
}
