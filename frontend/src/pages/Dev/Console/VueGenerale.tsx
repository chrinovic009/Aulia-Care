import { tr, tx } from "../../../i18n";
import { Badge, day, moment, money, Panel, Stat, State, Table, useConsole } from "./shared";
import { auditActionLabel, auditDetail } from "./audit-labels";

type Finding = { kind: string; severity: string; clinicName: string | null; title: string; detail: string; recommendation: string };
type Overview = {
  establishments: { total: number; active: number; suspended: number; trial: number };
  groups: number; users: number; activeSuperAdmins: number; activeDirectors: number;
  revenue: Record<string, { monthRevenue: number; yearRevenue: number; pending: number; overdue: number }>;
  expiring: Array<{ licenceId: string; clinicName: string; plan: string; endsAt: string; daysLeft: number }>;
  installations: { ONLINE: number; DEGRADED: number; OFFLINE: number; NEVER_SEEN: number };
  criticalIncidents: Finding[];
  recentActivity: Array<{ id: string; at: string; action: string; actor: string; clinic: string | null; summary: string }>;
};

/** Onglet 1 — état de la plateforme en un coup d'œil. */
export default function VueGenerale() {
  const { data, error, loading, reload } = useConsole<Overview>("/platform/console/overview");
  if (!data) return <State loading={loading} error={error} onRetry={reload} />;
  const currencies = Object.entries(data.revenue);
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Établissements utilisant Aulia Care" value={data.establishments.total} hint={tr("{0} actifs · {1} suspendus · {2} en essai", data.establishments.active, data.establishments.suspended, data.establishments.trial)} />
        <Stat label="Groupes hospitaliers" value={data.groups} />
        <Stat label="Utilisateurs" value={data.users} hint="Comptes du personnel, hors patients" />
        <Stat label="DG et Super Admin actifs" value={`${data.activeDirectors} / ${data.activeSuperAdmins}`} hint="DG affectés / Super Admin actifs" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {currencies.length ? currencies.map(([currency, row]) => (
          <Stat key={currency} label={tr("Revenus des abonnements ({0})", currency)} value={money(row.monthRevenue, currency)} hint={tr("Année : {0} · à encaisser : {1} · en retard : {2}", money(row.yearRevenue, currency), money(row.pending, currency), money(row.overdue, currency))} tone={row.overdue > 0 ? "warn" : "default"} />
        )) : <Stat label="Revenus des abonnements" value="—" hint="Aucune facture émise" />}
        <Stat label="Installations en ligne" value={data.installations.ONLINE} tone="good" />
        <Stat label="Installations dégradées" value={data.installations.DEGRADED} tone={data.installations.DEGRADED ? "warn" : "default"} />
        <Stat label="Hors ligne ou jamais vues" value={data.installations.OFFLINE + data.installations.NEVER_SEEN} tone={data.installations.OFFLINE + data.installations.NEVER_SEEN ? "bad" : "default"} />
      </div>
      <div className="grid gap-6 xl:grid-cols-2">
        <Panel title="Incidents critiques">
          <Table head={["Établissement", "Incident", "Action recommandée"]} empty="Aucun incident critique." rows={data.criticalIncidents.map((finding) => [finding.clinicName ?? "—", <span key="t"><Badge status={finding.severity} /> {finding.title}<br /><span className="text-xs text-gray-500">{finding.detail}</span></span>, finding.recommendation])} />
        </Panel>
        <Panel title="Abonnements bientôt expirés">
          <Table head={["Établissement", "Offre", "Échéance", "Jours"]} empty="Aucune échéance dans les 30 jours." rows={data.expiring.map((row) => [row.clinicName, row.plan, day(row.endsAt), <Badge key="d" status={row.daysLeft <= 7 ? "CRITICAL" : "MEDIUM"} label={String(row.daysLeft)} />])} />
        </Panel>
      </div>
      <Panel title="Dernières activités importantes">
        <Table head={["Date", "Action", "Auteur", "Établissement", "Détail"]} empty={tx("Aucune activité enregistrée.")} rows={data.recentActivity.map((row) => [moment(row.at), auditActionLabel(row.action), row.actor, row.clinic ?? "—", auditDetail(row.summary)])} />
      </Panel>
    </div>
  );
}
