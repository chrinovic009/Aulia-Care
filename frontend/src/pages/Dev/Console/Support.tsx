import { useState } from "react";
import { tr, tx } from "../../../i18n";
import { Badge, buttonClass, ClinicSelect, Feedback, ghostClass, inputClass, moment, Panel, Stat, State, Table, useAction, useClinics, useConsole } from "./shared";

type Ticket = { id: string; subject: string; description: string; category: string; priority: string; status: string; assignedToName: string | null; clinic: { name: string } | null; createdAt: string; resolvedAt: string | null; overdue: boolean; history: Array<{ at: string; by: string; note: string }> };
type Data = { targets: Record<string, number>; averageResolutionHours: number | null; tickets: Ticket[] };
const CATEGORIES: Record<string, string> = { TECHNICAL: "Technique", ACCOUNT: "Compte et accès", BILLING: "Facturation", TRAINING: "Formation", SECURITY: "Sécurité", OTHER: "Autre" };
const STATUSES: Record<string, string> = { OPEN: "Ouvert", IN_PROGRESS: "En cours", WAITING: "En attente client", RESOLVED: "Résolu", CLOSED: "Clos" };
const emptyTicket = { clinicId: "", subject: "", description: "", category: "TECHNICAL", priority: "NORMAL", assignedToName: "" };

/** Onglet 11 — demandes, affectation aux agents, priorités, délais de résolution et historique. */
export default function Support() {
  const { data, error, loading, reload } = useConsole<Data>("/platform/console/tickets");
  const clinics = useClinics();
  const { busy, message, run } = useAction(reload);
  const [draft, setDraft] = useState(emptyTicket);
  const [open, setOpen] = useState<string | null>(null);
  const [update, setUpdate] = useState({ status: "", priority: "", assignedToName: "", note: "" });
  if (!data) return <State loading={loading} error={error} onRetry={reload} />;
  const active = data.tickets.filter((row) => !["RESOLVED", "CLOSED"].includes(row.status));
  const selected = data.tickets.find((row) => row.id === open) ?? null;
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Tickets ouverts" value={active.length} />
        <Stat label="Critiques" value={active.filter((row) => row.priority === "CRITICAL").length} tone={active.some((row) => row.priority === "CRITICAL") ? "bad" : "default"} />
        <Stat label="Hors délai" value={active.filter((row) => row.overdue).length} tone={active.some((row) => row.overdue) ? "warn" : "default"} />
        <Stat label="Délai moyen de résolution" value={data.averageResolutionHours == null ? "—" : tr("{0} h", data.averageResolutionHours)} hint={tr("Cibles : critique {0} h, élevée {1} h, normale {2} h", data.targets.CRITICAL, data.targets.HIGH, data.targets.NORMAL)} />
      </div>
      <Feedback message={message} />
      <Panel title="Nouvelle demande">
        <div className="grid gap-3 md:grid-cols-3">
          <ClinicSelect value={draft.clinicId} onChange={(id) => setDraft({ ...draft, clinicId: id })} clinics={clinics.data ?? []} allowEmpty="Aucun établissement précis" />
          <input className={inputClass} placeholder={tx("Objet")} value={draft.subject} onChange={(event) => setDraft({ ...draft, subject: event.target.value })} />
          <input className={inputClass} placeholder={tx("Agent affecté")} value={draft.assignedToName} onChange={(event) => setDraft({ ...draft, assignedToName: event.target.value })} />
          <select className={inputClass} value={draft.category} onChange={(event) => setDraft({ ...draft, category: event.target.value })}>{Object.entries(CATEGORIES).map(([key, label]) => <option key={key} value={key}>{tx(label)}</option>)}</select>
          <select className={inputClass} value={draft.priority} onChange={(event) => setDraft({ ...draft, priority: event.target.value })}>{["CRITICAL", "HIGH", "NORMAL", "LOW"].map((level) => <option key={level} value={level}>{level}</option>)}</select>
        </div>
        <textarea className={`${inputClass} mt-3 h-20 py-2`} placeholder={tx("Description du problème (sans donnée de patient)")} value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} />
        <button type="button" className={`${buttonClass} mt-3`} disabled={busy || !draft.subject || !draft.description} onClick={async () => { if (await run("/platform/console/tickets", "POST", draft, tx("Ticket ouvert."))) setDraft(emptyTicket); }}>{tx("Ouvrir le ticket")}</button>
      </Panel>
      <Panel title="Tickets">
        <Table head={["Ouvert le", "Établissement", "Objet", "Priorité", "État", "Agent", ""]} empty="Aucun ticket." rows={data.tickets.map((row) => [moment(row.createdAt), row.clinic?.name ?? "—", <span key="s">{row.subject}<br /><span className="text-xs text-gray-500">{tx(CATEGORIES[row.category] ?? row.category)}</span></span>, <span key="p"><Badge status={row.priority} />{row.overdue ? <> <Badge status="OVERDUE" label={tx("Hors délai")} /></> : null}</span>, <Badge key="st" status={row.status} label={tx(STATUSES[row.status] ?? row.status)} />, row.assignedToName ?? "—", <button key="o" type="button" className={ghostClass} onClick={() => { setOpen(row.id); setUpdate({ status: row.status, priority: row.priority, assignedToName: row.assignedToName ?? "", note: "" }); }}>{tx("Suivre")}</button>])} />
      </Panel>
      {selected ? (
        <Panel title={selected.subject} action={<button type="button" className={ghostClass} onClick={() => setOpen(null)}>{tx("Fermer")}</button>}>
          <p className="mb-3 whitespace-pre-line text-sm text-gray-700 dark:text-gray-300">{selected.description}</p>
          <ol className="mb-4 space-y-1 border-l border-gray-200 pl-3 text-sm dark:border-gray-800">{selected.history.map((entry, index) => <li key={index}><span className="text-xs text-gray-500">{moment(entry.at)} · {entry.by}</span><br />{entry.note}</li>)}</ol>
          <div className="grid gap-3 md:grid-cols-4">
            <select className={inputClass} value={update.status} onChange={(event) => setUpdate({ ...update, status: event.target.value })}>{Object.entries(STATUSES).map(([key, label]) => <option key={key} value={key}>{tx(label)}</option>)}</select>
            <select className={inputClass} value={update.priority} onChange={(event) => setUpdate({ ...update, priority: event.target.value })}>{["CRITICAL", "HIGH", "NORMAL", "LOW"].map((level) => <option key={level} value={level}>{level}</option>)}</select>
            <input className={inputClass} placeholder={tx("Agent affecté")} value={update.assignedToName} onChange={(event) => setUpdate({ ...update, assignedToName: event.target.value })} />
            <input className={inputClass} placeholder={tx("Intervention, note")} value={update.note} onChange={(event) => setUpdate({ ...update, note: event.target.value })} />
          </div>
          <button type="button" className={`${buttonClass} mt-3`} disabled={busy} onClick={() => run(`/platform/console/tickets/${selected.id}`, "PATCH", update, tx("Ticket mis à jour."))}>{tx("Enregistrer l’intervention")}</button>
        </Panel>
      ) : null}
    </div>
  );
}
