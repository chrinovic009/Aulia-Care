import { useCallback, useEffect, useState } from "react";
import { BellRing, IdCard, Monitor, Printer, RefreshCw, Ticket, UserPlus, Users } from "lucide-react";
import PageMeta from "../../components/common/PageMeta";
import { AdminPageShell, Panel } from "../Administration/adminUi";
import { apiFetch } from "../../config/api";
import { useAuth } from "../../context/AuthContext";
import { PatientSearch } from "../Unites/shared";
import { code39Bars } from "./code39";

type TicketRow = { id: string; label: string; service: string; status: string; priority: boolean; counter: string | null; issuedAt: string; calledAt: string | null; patient?: { firstName: string; lastName: string } | null };
type Bracelet = { id: string; firstName: string; lastName: string; middleName: string | null; gender: string; dateOfBirth: string; bloodType: string | null; code: string; allergies: string[] };
type Companion = { id: string; fullName: string; relation: string; phone: string | null; badgeNumber: string; overnight: boolean; startAt: string; endAt: string | null; patient: { id: string; firstName: string; lastName: string } };
type Picked = { id: string; firstName: string; lastName: string };

const SERVICES: Record<string, string> = { ACCUEIL: "Accueil", CAISSE: "Caisse", CONSULTATION: "Consultation", LABORATOIRE: "Laboratoire", IMAGERIE: "Imagerie", PHARMACIE: "Pharmacie", MATERNITE: "Maternité / CPN" };
const input = "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950";
const btn = "inline-flex items-center gap-2 rounded-lg bg-aulia-teal px-3 py-2 text-sm font-semibold text-white disabled:opacity-50";
const ghost = "inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200";
const STATUS: Record<string, string> = { WAITING: "En attente", CALLED: "Appelé", SERVED: "Servi", NO_SHOW: "Absent" };

function Barcode({ value, height = 40 }: { value: string; height?: number }) {
  const { bars, width } = code39Bars(value);
  return <svg viewBox={`0 0 ${width} ${height}`} width={width * 1.6} height={height} preserveAspectRatio="none">{bars.map((bar, i) => <rect key={i} x={bar.x} y={0} width={bar.w} height={height} fill="black" />)}</svg>;
}

/** Guichet d'accueil : tickets d'appel, appel au guichet, bracelets d'identification, accompagnants. */
export default function AccueilGuichet() {
  const { currentUser } = useAuth();
  const desk = ["RECEPTIONIST", "NURSE", "MIDWIFE", "ADMIN", "SUPER_ADMIN"].includes(currentUser?.primaryRole ?? "");
  const [tab, setTab] = useState<"tickets" | "bracelet" | "companions">("tickets");
  const [service, setService] = useState("ACCUEIL");
  const [counter, setCounter] = useState(() => { try { return localStorage.getItem("aulia.counter") ?? ""; } catch { return ""; } });
  const [tickets, setTickets] = useState<TicketRow[]>([]);
  const [issued, setIssued] = useState<TicketRow | null>(null);
  const [ticketPatient, setTicketPatient] = useState<Picked | null>(null);
  const [priority, setPriority] = useState(false);
  const [bracelet, setBracelet] = useState<Bracelet | null>(null);
  const [companions, setCompanions] = useState<Companion[]>([]);
  const [companionFor, setCompanionFor] = useState<Picked | null>(null);
  const [companion, setCompanion] = useState({ fullName: "", relation: "", phone: "", idDocument: "", overnight: false });
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setTickets(await apiFetch<TicketRow[]>(`/reception-desk/tickets?service=${service}`));
      if (desk) setCompanions(await apiFetch<Companion[]>("/reception-desk/companions"));
      setError(null);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Chargement impossible."); }
  }, [service, desk]);
  useEffect(() => { void load(); const timer = window.setInterval(() => void load(), 15000); return () => window.clearInterval(timer); }, [load]);
  const act = async (work: () => Promise<unknown>, done?: string) => { try { const result = await work(); if (done) setMessage(done); setError(null); await load(); return result; } catch (caught) { setError(caught instanceof Error ? caught.message : "Action impossible."); return null; } };
  const post = <T,>(path: string, body: unknown = {}) => apiFetch<T>(path, { method: "POST", body: JSON.stringify(body) });

  return (
    <AdminPageShell title="Accueil et salle d’attente" subtitle="Tickets d’appel par service avec écran d’affichage, bracelets d’identification imprimables et accompagnants des patients hospitalisés."
      actions={<><a className={ghost} href="/ecran-appel" target="_blank" rel="noreferrer"><Monitor size={16} /> Ouvrir l’écran d’appel</a><button className={ghost} onClick={() => void load()}><RefreshCw size={16} /></button></>}>
      <PageMeta title="Accueil — tickets, bracelets, accompagnants" description="Guichet d'accueil" />
      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700 print:hidden">{error}</p>}
      {message && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700 print:hidden">{message}</p>}
      <div className="flex flex-wrap gap-2 print:hidden">
        <button className={tab === "tickets" ? btn : ghost} onClick={() => setTab("tickets")}><Ticket size={16} /> Tickets</button>
        {desk && <button className={tab === "bracelet" ? btn : ghost} onClick={() => setTab("bracelet")}><IdCard size={16} /> Bracelet</button>}
        {desk && <button className={tab === "companions" ? btn : ghost} onClick={() => setTab("companions")}><Users size={16} /> Accompagnants</button>}
      </div>

      {tab === "tickets" && (
        <>
          <div className="grid gap-4 lg:grid-cols-2 print:hidden">
            {desk && (
              <Panel title="Délivrer un ticket">
                <select className={input} value={service} onChange={(e) => setService(e.target.value)}>{Object.entries(SERVICES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
                <div className="mt-2">{ticketPatient ? <p className="text-sm">Patient : <b>{ticketPatient.lastName} {ticketPatient.firstName}</b> <button className="underline" onClick={() => setTicketPatient(null)}>retirer</button></p> : <PatientSearch onPick={(p) => setTicketPatient(p)} placeholder="Patient (facultatif)" />}</div>
                <label className="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={priority} onChange={(e) => setPriority(e.target.checked)} /> Prioritaire (urgence, grossesse, personne âgée ou handicapée)</label>
                <button className={`${btn} mt-3`} onClick={() => void act(async () => { const t = await post<TicketRow>("/reception-desk/tickets", { service, patientId: ticketPatient?.id, priority }); setIssued(t); setTicketPatient(null); setPriority(false); window.setTimeout(() => window.print(), 100); })}><Printer size={16} /> Délivrer et imprimer</button>
              </Panel>
            )}
            <Panel title="Appeler au guichet">
              <select className={input} value={service} onChange={(e) => setService(e.target.value)}>{Object.entries(SERVICES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
              <input className={`${input} mt-2`} placeholder="Guichet / salle (ex. Guichet 2, Box 3)" value={counter} onChange={(e) => { setCounter(e.target.value); try { localStorage.setItem("aulia.counter", e.target.value); } catch { /* préférence locale facultative */ } }} />
              <button className={`${btn} mt-3`} disabled={!counter} onClick={() => void act(async () => { const t = await post<TicketRow | null>("/reception-desk/tickets/call-next", { service, counter }); setMessage(t ? `Ticket ${t.label} appelé au ${counter}.` : "Aucun ticket en attente."); })}><BellRing size={16} /> Appeler le suivant</button>
            </Panel>
          </div>
          <Panel title={`File du jour — ${SERVICES[service]}`}>
            <table className="w-full text-sm print:hidden">
              <thead><tr className="text-left text-slate-500"><th>Ticket</th><th>Patient</th><th>Statut</th><th>Guichet</th><th /></tr></thead>
              <tbody>{tickets.map((t) => (
                <tr key={t.id} className="border-t border-slate-100 dark:border-slate-800">
                  <td className="py-1 font-mono font-semibold">{t.label}{t.priority ? " ★" : ""}</td><td>{t.patient ? `${t.patient.lastName} ${t.patient.firstName}` : "—"}</td><td>{STATUS[t.status] ?? t.status}</td><td>{t.counter ?? ""}</td>
                  <td className="flex gap-1 py-1">{t.status === "CALLED" && <>
                    <button className={ghost} onClick={() => void act(() => post(`/reception-desk/tickets/${t.id}/recall`), "Rappelé.")}>Rappeler</button>
                    <button className={ghost} onClick={() => void act(() => post(`/reception-desk/tickets/${t.id}/close`, { status: "SERVED" }))}>Servi</button>
                    <button className={ghost} onClick={() => void act(() => post(`/reception-desk/tickets/${t.id}/close`, { status: "NO_SHOW" }))}>Absent</button>
                  </>}</td>
                </tr>
              ))}</tbody>
            </table>
          </Panel>
          {issued && (
            <div className="hidden print:block print:w-[58mm] print:text-center">
              <p className="text-sm">{SERVICES[issued.service]}</p><p className="text-5xl font-bold">{issued.label}</p>
              <p className="text-xs">{new Date(issued.issuedAt).toLocaleString("fr-FR")}</p><p className="text-xs">Merci de patienter, votre numéro s’affichera à l’écran.</p>
            </div>
          )}
        </>
      )}

      {tab === "bracelet" && desk && (
        <>
          <Panel title="Bracelet d’identification"><div className="print:hidden"><PatientSearch onPick={(p) => void act(async () => setBracelet(await apiFetch<Bracelet>(`/reception-desk/bracelet/${p.id}`)))} /></div></Panel>
          {bracelet && (
            <div>
              <button className={`${btn} mb-3 print:hidden`} onClick={() => window.print()}><Printer size={16} /> Imprimer le bracelet</button>
              <div className="flex w-[250mm] max-w-full items-center gap-4 rounded-md border-2 border-slate-800 bg-white p-2 text-slate-900 print:border">
                <div className="flex-1 leading-tight">
                  <p className="text-lg font-bold uppercase">{bracelet.lastName} {bracelet.middleName ?? ""}</p>
                  <p className="text-base">{bracelet.firstName}</p>
                  <p className="text-sm">Né(e) le {new Date(bracelet.dateOfBirth).toLocaleDateString("fr-FR")} · {bracelet.gender?.toUpperCase().startsWith("F") ? "F" : "M"}{bracelet.bloodType ? ` · Gr. ${bracelet.bloodType}` : ""}</p>
                  {bracelet.allergies.length > 0 && <p className="text-sm font-bold text-red-700">ALLERGIES : {bracelet.allergies.join(", ")}</p>}
                </div>
                <div className="text-center"><Barcode value={bracelet.code} /><p className="font-mono text-xs">{bracelet.code}</p></div>
              </div>
            </div>
          )}
        </>
      )}

      {tab === "companions" && desk && (
        <>
          <Panel title="Enregistrer un accompagnant (patient hospitalisé)">
            {companionFor ? <p className="mb-2 text-sm">Patient : <b>{companionFor.lastName} {companionFor.firstName}</b> <button className="underline" onClick={() => setCompanionFor(null)}>changer</button></p> : <PatientSearch onPick={(p) => setCompanionFor(p)} />}
            <div className="mt-2 grid gap-2 sm:grid-cols-4">
              <input className={input} placeholder="Nom complet" value={companion.fullName} onChange={(e) => setCompanion({ ...companion, fullName: e.target.value })} />
              <input className={input} placeholder="Lien (mère, époux…)" value={companion.relation} onChange={(e) => setCompanion({ ...companion, relation: e.target.value })} />
              <input className={input} placeholder="Téléphone" value={companion.phone} onChange={(e) => setCompanion({ ...companion, phone: e.target.value })} />
              <input className={input} placeholder="Pièce d’identité" value={companion.idDocument} onChange={(e) => setCompanion({ ...companion, idDocument: e.target.value })} />
            </div>
            <label className="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={companion.overnight} onChange={(e) => setCompanion({ ...companion, overnight: e.target.checked })} /> Reste la nuit</label>
            <button className={`${btn} mt-2`} disabled={!companionFor} onClick={() => void act(async () => { const c = await post<Companion>("/reception-desk/companions", { ...companion, patientId: companionFor?.id }); setMessage(`Badge ${c.badgeNumber} remis.`); setCompanion({ fullName: "", relation: "", phone: "", idDocument: "", overnight: false }); })}><UserPlus size={16} /> Enregistrer et remettre le badge</button>
          </Panel>
          <Panel title="Accompagnants présents">
            <table className="w-full text-sm"><thead><tr className="text-left text-slate-500"><th>Badge</th><th>Accompagnant</th><th>Patient</th><th>Depuis</th><th /></tr></thead>
              <tbody>{companions.map((c) => (
                <tr key={c.id} className="border-t border-slate-100 dark:border-slate-800"><td className="py-1 font-mono">{c.badgeNumber}</td><td>{c.fullName} ({c.relation}){c.overnight ? " · nuit" : ""}</td><td>{c.patient.lastName} {c.patient.firstName}</td><td>{new Date(c.startAt).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}</td>
                  <td><button className={ghost} onClick={() => void act(() => post(`/reception-desk/companions/${c.id}/end`), "Badge restitué.")}>Badge restitué</button></td></tr>
              ))}</tbody></table>
          </Panel>
        </>
      )}
    </AdminPageShell>
  );
}
