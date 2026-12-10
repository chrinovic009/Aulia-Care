import { useState } from "react";
import { Copy, Server } from "lucide-react";
import { tr, tx } from "../../../i18n";
import { Badge, buttonClass, ClinicSelect, Feedback, ghostClass, inputClass, moment, Panel, Stat, State, Table, useAction, useClinics, useConsole } from "./shared";

type Installation = { id: string; name: string; kind: string; hostname: string | null; version: string | null; health: string; clinic: { id: string; name: string; status: string }; lastHeartbeatAt: string | null; lastBackupAt: string | null; lastBackupOk: boolean | null; lastSyncAt: string | null; syncBacklog: number | null; cpuPercent: number | null; memoryPercent: number | null; diskPercent: number | null; errorCount24h: number; lastError: string | null; services: Record<string, string> | null };
const pct = (value: number | null) => (value == null ? "—" : `${Math.round(value)} %`);
const KINDS: Record<string, string> = { CLINIC_CORE: "Clinic Core", SERVER: "Serveur d’établissement", BACKUP_NODE: "Nœud de sauvegarde", GATEWAY: "Passerelle" };

/** Onglet 7 — installations, serveurs et santé technique. Abonnement actif et serveur hors ligne sont deux états distincts. */
export default function Infrastructure() {
  const { data, error, loading, reload } = useConsole<Installation[]>("/platform/console/installations");
  const clinics = useClinics();
  const { busy, message, run } = useAction(reload);
  const [form, setForm] = useState({ clinicId: "", name: "", kind: "CLINIC_CORE", hostname: "" });
  const [issuedKey, setIssuedKey] = useState<string | null>(null);
  const count = (health: string) => (data ?? []).filter((row) => row.health === health).length;
  const register = async () => {
    const result = await run<{ installationKey: string }>("/platform/console/installations", "POST", form, tx("Installation enregistrée."));
    if (result) { setIssuedKey(result.installationKey); setForm({ ...form, name: "", hostname: "" }); }
  };
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="En ligne" value={count("ONLINE")} tone="good" />
        <Stat label="Dégradées" value={count("DEGRADED")} tone={count("DEGRADED") ? "warn" : "default"} />
        <Stat label="Hors ligne" value={count("OFFLINE")} tone={count("OFFLINE") ? "bad" : "default"} />
        <Stat label="Jamais vues" value={count("NEVER_SEEN")} tone={count("NEVER_SEEN") ? "warn" : "default"} />
      </div>
      <Feedback message={message} />
      <Panel title="Enregistrer une installation">
        <div className="grid gap-3 md:grid-cols-5">
          <ClinicSelect value={form.clinicId} onChange={(id) => setForm({ ...form, clinicId: id })} clinics={clinics.data ?? []} />
          <input className={inputClass} placeholder={tx("Nom (ex. Serveur principal)")} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
          <select className={inputClass} value={form.kind} onChange={(event) => setForm({ ...form, kind: event.target.value })}>{Object.entries(KINDS).map(([key, label]) => <option key={key} value={key}>{tx(label)}</option>)}</select>
          <input className={inputClass} placeholder={tx("Nom d’hôte (facultatif)")} value={form.hostname} onChange={(event) => setForm({ ...form, hostname: event.target.value })} />
          <button type="button" className={buttonClass} disabled={busy || !form.clinicId || !form.name} onClick={register}><Server className="h-4 w-4" />{tx("Enregistrer")}</button>
        </div>
        {issuedKey ? (
          <div className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
            <p className="font-medium">{tx("Clé de l’installation — affichée une seule fois. Copiez-la dans la configuration du serveur (AULIA_INSTALLATION_KEY).")}</p>
            <div className="mt-2 flex items-center gap-2"><code className="break-all rounded bg-white px-2 py-1 text-xs dark:bg-gray-900">{issuedKey}</code><button type="button" className={ghostClass} onClick={() => void navigator.clipboard?.writeText(issuedKey)}><Copy className="h-3 w-3" />{tx("Copier")}</button><button type="button" className={ghostClass} onClick={() => setIssuedKey(null)}>{tx("Masquer")}</button></div>
            <p className="mt-2 text-xs">{tx("Sur le PC serveur de l’établissement, lancez « Relier a la console.cmd » (dossier scripts\\production) : il demande l’adresse de cette console et cette clé, puis le serveur envoie toutes les 5 minutes sa version, ses ressources, sa dernière sauvegarde et l’état de sa base. Connexion sortante uniquement, aucune donnée médicale.")}</p>
          </div>
        ) : null}
      </Panel>
      <Panel title="Installations">
        {!data ? <State loading={loading} error={error} onRetry={reload} /> : (
          <Table head={["Installation", "Établissement (accès)", "Version", "Signal", "Sauvegarde", "Synchronisation", "Ressources", "Erreurs 24 h"]} empty="Aucune installation enregistrée." rows={data.map((row) => [
            <span key="n">{row.name}<br /><span className="text-xs text-gray-500">{tx(KINDS[row.kind] ?? row.kind)}{row.hostname ? ` · ${row.hostname}` : ""}</span></span>,
            <span key="c">{row.clinic.name}<br /><Badge status={row.clinic.status} /></span>,
            row.version ?? "—",
            <span key="h"><Badge status={row.health} /><br /><span className="text-xs text-gray-500">{moment(row.lastHeartbeatAt)}</span></span>,
            <span key="b">{row.lastBackupOk === false ? <Badge status="FAILED" /> : null} {moment(row.lastBackupAt)}</span>,
            <span key="s">{moment(row.lastSyncAt)}{row.syncBacklog ? <><br /><span className="text-xs text-amber-600">{tr("{0} en attente", row.syncBacklog)}</span></> : null}</span>,
            <span key="r" className="text-xs">CPU {pct(row.cpuPercent)} · RAM {pct(row.memoryPercent)} · {tx("disque")} {pct(row.diskPercent)}{row.services ? <><br />{Object.entries(row.services).map(([name, state]) => `${name}: ${state}`).join(" · ")}</> : null}</span>,
            <span key="e">{row.errorCount24h}{row.lastError ? <><br /><span className="text-xs text-red-600">{row.lastError}</span></> : null}</span>,
          ])} />
        )}
      </Panel>
    </div>
  );
}
