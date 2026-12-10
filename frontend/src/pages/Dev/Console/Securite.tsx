import { useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { tr, tx } from "../../../i18n";
import { Badge, buttonClass, ClinicSelect, Feedback, ghostClass, inputClass, moment, Panel, Stat, State, Table, useAction, useClinics, useConsole } from "./shared";

type Retention = { medicalRecordsYears: number; auditJournalYears: number; platformLogsDays: number; backupsDays: number; medicalAccessMaxHours: number; dataOwnership: string };
type Data = {
  events: Array<{ id: string; kind: string; severity: string; summary: string; status: string; detectedAt: string; clinic: { name: string } | null }>;
  suspiciousLogins: Array<{ key: string; kind: string; failures: number }>;
  failedLogins24h: number;
  blockedAccounts: Array<{ id: string; displayName: string; status: string; primaryRole: string }>;
  pinLockedAccounts: number;
  backups: Array<{ clinicId: string; name: string; lastBackupAt: string | null; lastBackupOk: boolean | null; stale: boolean }>;
  accessRequests: Array<{ id: string; clinic: { name: string }; scope: string; reason: string; status: string; createdAt: string; expiresAt: string | null }>;
  retention: Retention;
};
type Isolation = { checkedAt: string; ok: boolean; unprotectedTables: string[]; crossTenantBlocked: boolean };
const SCOPES: Record<string, string> = { TECHNICAL_DIAGNOSIS: "Diagnostic technique", ONE_PATIENT_RECORD: "Un dossier précis", DATA_MIGRATION: "Migration de données", LEGAL_REQUEST: "Réquisition légale" };

/** Onglet 10 — sécurité et conformité. Le propriétaire du logiciel n'est pas propriétaire des données médicales. */
export default function Securite() {
  const { data, error, loading, reload } = useConsole<Data>("/platform/console/security");
  const clinics = useClinics();
  const { busy, message, run } = useAction(reload);
  const [isolation, setIsolation] = useState<Isolation | null>(null);
  const [incident, setIncident] = useState({ clinicId: "", kind: "", severity: "MEDIUM", summary: "" });
  const [access, setAccess] = useState({ clinicId: "", scope: "TECHNICAL_DIAGNOSIS", reason: "" });
  const [retention, setRetention] = useState<Retention | null>(null);
  useEffect(() => { if (data) setRetention(data.retention); }, [data]);
  if (!data) return <State loading={loading} error={error} onRetry={reload} />;
  const staleBackups = data.backups.filter((row) => row.stale);
  return (
    <div className="space-y-6">
      <p className="rounded-lg bg-blue-50 px-3 py-2 text-sm text-blue-800 dark:bg-blue-500/10 dark:text-blue-300">{tx(data.retention.dataOwnership)}</p>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <Stat label="Incidents ouverts" value={data.events.filter((row) => row.status === "OPEN").length} tone={data.events.some((row) => row.status === "OPEN") ? "bad" : "default"} />
        <Stat label="Échecs de connexion (24 h)" value={data.failedLogins24h} />
        <Stat label="Connexions suspectes" value={data.suspiciousLogins.length} tone={data.suspiciousLogins.length ? "warn" : "default"} />
        <Stat label="Comptes bloqués ou suspendus" value={data.blockedAccounts.length + data.pinLockedAccounts} />
        <Stat label="Sauvegardes à vérifier" value={staleBackups.length} tone={staleBackups.length ? "bad" : "good"} />
      </div>
      <Feedback message={message} />
      <Panel title="Isolation entre établissements" action={<button type="button" className={buttonClass} disabled={busy} onClick={async () => { const result = await run<Isolation>("/platform/console/security/isolation-check", "POST", undefined); if (result) setIsolation(result); }}><ShieldCheck className="h-4 w-4" />{tx("Lancer le contrôle")}</button>}>
        {isolation ? (
          <p className={`text-sm ${isolation.ok ? "text-emerald-700" : "text-red-600"}`}>{isolation.ok ? tr("Conforme ({0}) : toutes les tables d’établissement sont isolées et un établissement ne voit pas les lignes d’un autre.", moment(isolation.checkedAt)) : tr("Anomalie : {0}", isolation.unprotectedTables.join(", ") || tx("le prédicat inter-établissements laisse passer"))}</p>
        ) : <p className="text-sm text-gray-500">{tx("Le contrôle interroge PostgreSQL : tables sans isolation forcée et test d’accès croisé entre deux établissements.")}</p>}
      </Panel>
      <div className="grid gap-6 xl:grid-cols-2">
        <Panel title="Incidents de sécurité">
          <Table head={["Date", "Établissement", "Incident", "Gravité", ""]} empty="Aucun incident." rows={data.events.map((row) => [moment(row.detectedAt), row.clinic?.name ?? tx("Plateforme"), <span key="k">{row.kind}<br /><span className="text-xs text-gray-500">{row.summary}</span></span>, <Badge key="g" status={row.severity} />, row.status === "OPEN" ? <button key="r" type="button" className={ghostClass} disabled={busy} onClick={() => run(`/platform/console/security/events/${row.id}/resolve`, "POST", { note: window.prompt(tx("Mesure prise :")) ?? "" }, tx("Incident résolu."))}>{tx("Résoudre")}</button> : <Badge key="s" status={row.status} />])} />
          <div className="mt-4 grid gap-2 md:grid-cols-2">
            <ClinicSelect value={incident.clinicId} onChange={(id) => setIncident({ ...incident, clinicId: id })} clinics={clinics.data ?? []} allowEmpty="Plateforme entière" />
            <input className={inputClass} placeholder={tx("Type (ex. COMPTE_COMPROMIS)")} value={incident.kind} onChange={(event) => setIncident({ ...incident, kind: event.target.value })} />
            <select className={inputClass} value={incident.severity} onChange={(event) => setIncident({ ...incident, severity: event.target.value })}>{["CRITICAL", "HIGH", "MEDIUM", "LOW"].map((level) => <option key={level} value={level}>{level}</option>)}</select>
            <input className={inputClass} placeholder={tx("Description")} value={incident.summary} onChange={(event) => setIncident({ ...incident, summary: event.target.value })} />
          </div>
          <button type="button" className={`${buttonClass} mt-2`} disabled={busy || !incident.kind || !incident.summary} onClick={async () => { if (await run("/platform/console/security/events", "POST", incident, tx("Incident enregistré."))) setIncident({ clinicId: "", kind: "", severity: "MEDIUM", summary: "" }); }}>{tx("Déclarer un incident")}</button>
        </Panel>
        <Panel title="Connexions suspectes et comptes bloqués">
          <Table head={["Compte ou adresse", "Échecs (24 h)"]} empty="Aucune tentative suspecte." rows={data.suspiciousLogins.map((row) => [`${row.kind === "ACCOUNT" ? tx("Compte") : tx("Adresse")} ${row.key}`, row.failures])} />
          <div className="mt-4"><Table head={["Compte bloqué", "Rôle", "État"]} empty="Aucun compte bloqué." rows={data.blockedAccounts.map((row) => [row.displayName, row.primaryRole, <Badge key="s" status={row.status} />])} /></div>
          {data.pinLockedAccounts ? <p className="mt-2 text-xs text-gray-500">{tr("{0} session(s) verrouillée(s) par PIN.", data.pinLockedAccounts)}</p> : null}
        </Panel>
        <Panel title="État des sauvegardes">
          <Table head={["Installation", "Dernière sauvegarde", "État"]} empty="Aucune installation." rows={data.backups.map((row) => [row.name, moment(row.lastBackupAt), row.stale ? <Badge key="s" status="FAILED" label={tx("À vérifier")} /> : <Badge key="o" status="ACTIVE" label={tx("Récente")} />])} />
        </Panel>
        <Panel title="Conservation et protection des données">
          {retention ? (
            <div className="grid gap-3 md:grid-cols-2">
              {([["medicalRecordsYears", "Dossiers médicaux (années)"], ["auditJournalYears", "Journal d’audit (années)"], ["platformLogsDays", "Journaux techniques (jours)"], ["backupsDays", "Sauvegardes (jours)"], ["medicalAccessMaxHours", "Durée max. d’un accès exceptionnel (heures)"]] as const).map(([key, label]) => (
                <label key={key} className="text-xs text-gray-500">{tx(label)}<input className={inputClass} inputMode="numeric" value={retention[key]} onChange={(event) => setRetention({ ...retention, [key]: Number(event.target.value) || 0 })} /></label>
              ))}
              <button type="button" className={`${buttonClass} self-end`} disabled={busy} onClick={() => run("/platform/console/security/retention", "PUT", retention, tx("Politique enregistrée."))}>{tx("Enregistrer")}</button>
            </div>
          ) : null}
        </Panel>
      </div>
      <Panel title="Accès exceptionnel au contenu médical">
        <p className="mb-3 text-sm text-gray-500 dark:text-gray-400">{tr("Exceptionnel, justifié, autorisé par le Super Admin de l’établissement, limité à {0} h et audité. Par défaut, la console ne montre que des métadonnées techniques et des statistiques agrégées.", data.retention.medicalAccessMaxHours)}</p>
        <div className="grid gap-3 md:grid-cols-4">
          <ClinicSelect value={access.clinicId} onChange={(id) => setAccess({ ...access, clinicId: id })} clinics={clinics.data ?? []} />
          <select className={inputClass} value={access.scope} onChange={(event) => setAccess({ ...access, scope: event.target.value })}>{Object.entries(SCOPES).map(([key, label]) => <option key={key} value={key}>{tx(label)}</option>)}</select>
          <input className={`${inputClass} md:col-span-2`} placeholder={tx("Justification précise (20 caractères au moins)")} value={access.reason} onChange={(event) => setAccess({ ...access, reason: event.target.value })} />
        </div>
        <button type="button" className={`${buttonClass} mt-3`} disabled={busy || !access.clinicId || access.reason.trim().length < 20} onClick={async () => { if (await run("/platform/console/security/medical-access", "POST", access, tx("Demande transmise à l’établissement."))) setAccess({ ...access, reason: "" }); }}>{tx("Demander l’autorisation")}</button>
        <div className="mt-4"><Table head={["Date", "Établissement", "Portée", "Justification", "Décision"]} empty="Aucune demande." rows={data.accessRequests.map((row) => [moment(row.createdAt), row.clinic.name, tx(SCOPES[row.scope] ?? row.scope), row.reason, <span key="s"><Badge status={row.status} />{row.expiresAt ? <><br /><span className="text-xs text-gray-500">{tr("jusqu’au {0}", moment(row.expiresAt))}</span></> : null}</span>])} /></div>
      </Panel>
    </div>
  );
}
