import { useCallback, useEffect, useState } from "react";
import { ClipboardList, Clock, RefreshCw, Siren, Users } from "lucide-react";
import PageBreadcrumb from "../../components/common/PageBreadCrumb";
import PageMeta from "../../components/common/PageMeta";
import { AdminPageShell, Panel, StatCard, formatDate } from "../Administration/adminUi";
import { apiFetch } from "../../config/api";
import { tr, tx, txn } from "../../i18n";

type Technician = {
  id: string; name: string; status: string; lastLoginAt: string | null;
  inProgress: number; urgentInProgress: number; doneToday: number; done30Days: number; averageMinutes: number | null;
};
type Waiting = { id: string; bodyPart: string; modality: string; urgency: string | null; status: string; createdAt: string; patient: string };
type Team = { technicians: Technician[]; unassigned: Waiting[] };

const URGENT = (urgency: string | null) => Boolean(urgency && urgency !== "ROUTINE");

/**
 * The radiologist in charge and the radiology technicians, as for the
 * laboratory: activity of each technician and assignment of the exams
 * waiting in the queue. Interpretation and validation stay with the radiologist.
 */
export default function TechniciensRadio() {
  const [team, setTeam] = useState<Team>({ technicians: [], unassigned: [] });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setTeam(await apiFetch<Team>("/imaging/team/technicians"));
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Chargement impossible.");
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const assign = async (requestId: string, technicianId: string) => {
    if (!technicianId) return;
    setBusy(requestId);
    try {
      await apiFetch(`/imaging/${encodeURIComponent(requestId)}/technician`, { method: "PATCH", body: JSON.stringify({ technicianId }) });
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Attribution impossible.");
    } finally {
      setBusy(null);
    }
  };

  const active = team.technicians.filter((technician) => technician.status === "ACTIVE");
  return (
    <AdminPageShell
      title={tx("Techniciens de radiologie")}
      subtitle={tx("Activité de l’équipe technique, attribution des examens en attente. L’interprétation et la validation restent au radiologue responsable.")}
      actions={<button onClick={() => void load()} className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white"><RefreshCw size={16} /> {tx("Actualiser")}</button>}
    >
      <PageMeta title={tx("Techniciens de radiologie | Aulia Care")} description={tx("Équipe technique de la radiologie et attribution des examens.")} />
      <PageBreadcrumb pageTitle={tx("Techniciens de radiologie")} />
      {error && <p className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{txn(error)}</p>}

      <div className="grid gap-4 md:grid-cols-4">
        <StatCard icon={<Users size={18} />} label={tx("Techniciens actifs")} value={active.length} tone="blue" />
        <StatCard icon={<ClipboardList size={18} />} label={tx("Examens non attribués")} value={team.unassigned.length} tone="amber" />
        <StatCard icon={<Siren size={18} />} label={tx("Urgences non attribuées")} value={team.unassigned.filter((row) => URGENT(row.urgency)).length} tone="red" />
        <StatCard icon={<Clock size={18} />} label={tx("Réalisés aujourd’hui")} value={team.technicians.reduce((sum, row) => sum + row.doneToday, 0)} tone="green" />
      </div>

      <Panel title={tx("Équipe")} subtitle={tx("Charge en cours et activité des 30 derniers jours (délai moyen : de la demande à l’examen terminé).")}>
        {team.technicians.length === 0 ? (
          <p className="text-sm text-slate-500">{tx("Aucun technicien de radiologie. L’administration les crée dans « Gestion du personnel » avec le rôle « Technicien de radiologie ».")}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="text-xs uppercase text-slate-500"><tr><th className="py-2">{tx("Technicien")}</th><th>{tx("En cours")}</th><th>{tx("Dont urgents")}</th><th>{tx("Aujourd’hui")}</th><th>{tx("30 jours")}</th><th>{tx("Délai moyen")}</th><th>{tx("Dernière connexion")}</th></tr></thead>
              <tbody>
                {team.technicians.map((technician) => (
                  <tr key={technician.id} className="border-t border-slate-100 dark:border-slate-800">
                    <td className="py-2 font-semibold text-slate-900 dark:text-white">{txn(technician.name)}{technician.status !== "ACTIVE" && <span className="ml-2 text-xs font-normal text-slate-400">{tx("inactif")}</span>}</td>
                    <td>{txn(technician.inProgress)}</td>
                    <td className={technician.urgentInProgress ? "font-semibold text-rose-600" : ""}>{txn(technician.urgentInProgress)}</td>
                    <td>{txn(technician.doneToday)}</td>
                    <td>{txn(technician.done30Days)}</td>
                    <td>{technician.averageMinutes === null ? "—" : tr("{0} min", technician.averageMinutes)}</td>
                    <td>{technician.lastLoginAt ? txn(formatDate(technician.lastLoginAt)) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel title={tx("Examens à attribuer")} subtitle={tx("Les urgences d’abord, puis par ancienneté. Un technicien peut aussi prendre lui-même un examen de la file.")}>
        {team.unassigned.length === 0 ? <p className="text-sm text-slate-500">{tx("Aucun examen en attente d’attribution.")}</p> : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {[...team.unassigned].sort((a, b) => Number(URGENT(b.urgency)) - Number(URGENT(a.urgency))).map((row) => (
              <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-sm">
                <span>
                  {URGENT(row.urgency) && <span className="mr-2 rounded bg-rose-100 px-1.5 py-0.5 text-xs font-semibold text-rose-700">{txn(row.urgency)}</span>}
                  <strong className="text-slate-900 dark:text-white">{txn(row.patient)}</strong> · {txn(row.modality)} · {txn(row.bodyPart)}
                  <span className="ml-2 text-xs text-slate-500">{tx("demandé le")} {txn(formatDate(row.createdAt))}</span>
                </span>
                <select disabled={busy === row.id || active.length === 0} defaultValue="" onChange={(event) => void assign(row.id, event.target.value)} className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-sm dark:border-slate-700 dark:bg-slate-950">
                  <option value="">{tx("Attribuer à…")}</option>
                  {active.map((technician) => <option key={technician.id} value={technician.id}>{txn(technician.name)} ({txn(technician.inProgress)} {tx("en cours)")}</option>)}
                </select>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </AdminPageShell>
  );
}
