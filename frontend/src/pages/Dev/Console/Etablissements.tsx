import { useState } from "react";
import { tr, tx } from "../../../i18n";
import CoucheChoix from "../CoucheChoix";
import { Badge, ClinicSelect, day, moment, money, Panel, Stat, State, Table, useClinics, useConsole } from "./shared";

type Record_ = {
  clinic: { id: string; name: string; legalName?: string | null; establishmentType: string; status: string; provisioningStatus: string; city?: string | null; country?: string | null; phone?: string | null; email?: string | null; createdAt: string };
  layers: { enabledLayers: string[]; configuredAt: string | null } | null;
  modules: { preset: string | null; enabledModules: string[]; updatedAt: string } | null;
  manager: { displayName: string; email: string; status: string } | null;
  group: { name: string; role: string } | null;
  directors: Array<{ id: string; functions: string[]; isMain: boolean; user: { displayName: string } | null }>;
  licences: Array<{ id: string; effectiveStatus: string; endsAt: string; plan: { name: string } }>;
  invoices: Array<{ id: string; number: string; label: string; amount: number; paid: number; currency: string; dueAt: string; status: string }>;
  installations: Array<{ id: string; name: string; kind: string; version: string | null; health: string; lastHeartbeatAt: string | null; lastBackupAt: string | null; diskPercent: number | null }>;
  deployments: Array<{ id: string; status: string; createdAt: string; release: { version: string } }>;
  indicators: { users: number; activeUsers: number; logins7d: number | null; openTickets: number };
  history: Array<{ id: string; at: string; action: string; summary: string }>;
};

/** Fiche détaillée : institutionnel, abonnement, responsable, installations, modules et historique (aucune donnée médicale). */
function FicheEtablissement({ clinicId }: { clinicId: string }) {
  const { data, error, loading, reload } = useConsole<Record_>(`/platform/console/clinics/${clinicId}`);
  if (!data) return <State loading={loading} error={error} onRetry={reload} />;
  const licence = data.licences[0];
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Accès au logiciel" value={<Badge status={data.clinic.status} />} hint={tr("Provisionnement : {0}", data.clinic.provisioningStatus)} />
        <Stat label="Abonnement" value={licence ? <Badge status={licence.effectiveStatus} /> : "—"} hint={licence ? tr("{0} jusqu’au {1}", licence.plan.name, day(licence.endsAt)) : "Aucune licence attribuée"} />
        <Stat label="Utilisateurs actifs" value={`${data.indicators.activeUsers} / ${data.indicators.users}`} hint={tr("Connexions sur 7 jours : {0}", data.indicators.logins7d ?? "—")} />
        <Stat label="Tickets ouverts" value={data.indicators.openTickets} tone={data.indicators.openTickets ? "warn" : "default"} />
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title="Informations institutionnelles">
          <dl className="grid grid-cols-2 gap-2 text-sm text-gray-700 dark:text-gray-300">
            <dt className="text-gray-500">{tx("Raison sociale")}</dt><dd>{data.clinic.legalName || data.clinic.name}</dd>
            <dt className="text-gray-500">{tx("Ville")}</dt><dd>{[data.clinic.city, data.clinic.country].filter(Boolean).join(", ") || "—"}</dd>
            <dt className="text-gray-500">{tx("Contact")}</dt><dd>{[data.clinic.phone, data.clinic.email].filter(Boolean).join(" · ") || "—"}</dd>
            <dt className="text-gray-500">{tx("Responsable principal")}</dt><dd>{data.manager ? `${data.manager.displayName} (${data.manager.email})` : "—"}</dd>
            <dt className="text-gray-500">{tx("Groupe hospitalier")}</dt><dd>{data.group ? `${data.group.name} — ${data.group.role}` : "—"}</dd>
            <dt className="text-gray-500">{tx("DG affectés")}</dt><dd>{data.directors.map((row) => `${row.user?.displayName ?? "?"}${row.isMain ? " ★" : ""} (${row.functions.join(", ")})`).join(" ; ") || "—"}</dd>
            <dt className="text-gray-500">{tx("Couches")}</dt><dd>{data.layers?.enabledLayers.join(" + ") || "—"}</dd>
            <dt className="text-gray-500">{tx("Modules")}</dt><dd>{data.modules ? tr("{0} modules ({1})", data.modules.enabledModules.length, data.modules.preset ?? tx("sur mesure")) : tx("Tous (non dimensionné)")}</dd>
          </dl>
        </Panel>
        <Panel title="Installations techniques">
          <Table head={["Installation", "Version", "État", "Dernier signal", "Sauvegarde", "Disque"]} empty="Aucune installation enregistrée." rows={data.installations.map((row) => [row.name, row.version ?? "—", <Badge key="h" status={row.health} />, moment(row.lastHeartbeatAt), moment(row.lastBackupAt), row.diskPercent == null ? "—" : `${Math.round(row.diskPercent)} %`])} />
        </Panel>
        <Panel title="Factures">
          <Table head={["N°", "Libellé", "Montant", "Payé", "Échéance", "État"]} empty="Aucune facture." rows={data.invoices.map((row) => [row.number, row.label, money(row.amount, row.currency), money(row.paid, row.currency), day(row.dueAt), <Badge key="s" status={row.status} />])} />
        </Panel>
        <Panel title="Historique">
          <Table head={["Date", "Action", "Détail"]} empty="Aucun historique." rows={data.history.map((row) => [moment(row.at), row.action, row.summary])} />
        </Panel>
      </div>
    </div>
  );
}

/** Onglet 2 — enregistrement et réglages (fonctionnement inchangé), puis fiche détaillée. */
export default function Etablissements() {
  const clinics = useClinics();
  const [clinicId, setClinicId] = useState("");
  return (
    <div className="space-y-6">
      <CoucheChoix />
      <Panel title="Fiche détaillée d’un établissement" action={<div className="w-72"><ClinicSelect value={clinicId} onChange={setClinicId} clinics={clinics.data ?? []} /></div>}>
        {clinicId ? <FicheEtablissement key={clinicId} clinicId={clinicId} /> : <p className="text-sm text-gray-500">{tx("Choisissez un établissement pour voir sa fiche.")}</p>}
      </Panel>
    </div>
  );
}
