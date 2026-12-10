import { useState } from "react";
import { Rocket, Undo2 } from "lucide-react";
import { tr, tx } from "../../../i18n";
import { Badge, buttonClass, day, Feedback, ghostClass, inputClass, Panel, Stat, State, Table, useAction, useConsole } from "./shared";

type Deployment = { id: string; status: string; errorCount: number; lastError: string | null; previousVersion: string | null; clinic: { id: string; name: string } };
type Release = { id: string; version: string; channel: string; notes: string | null; status: string; rolloutPercent: number; publishedAt: string | null; deployments: Deployment[] };
type Data = { releases: Release[]; stableVersion: string | null; versions: Array<{ clinicId: string; clinicName: string; version: string | null; upToDate: boolean }> };

/** Onglet 9 — versions publiées, déploiement progressif, erreurs après déploiement et retour arrière. */
export default function Versions() {
  const { data, error, loading, reload } = useConsole<Data>("/platform/console/releases");
  const { busy, message, run } = useAction(reload);
  const [draft, setDraft] = useState({ version: "", channel: "STABLE", notes: "" });
  const [share, setShare] = useState<Record<string, string>>({});
  if (!data) return <State loading={loading} error={error} onRetry={reload} />;
  const behind = data.versions.filter((row) => !row.upToDate);
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Version stable" value={data.stableVersion ?? "—"} />
        <Stat label="Établissements à jour" value={data.versions.length - behind.length} tone="good" />
        <Stat label="Pas encore mis à jour" value={behind.length} tone={behind.length ? "warn" : "default"} />
      </div>
      <Feedback message={message} />
      <Panel title="Préparer une mise à jour">
        <div className="grid gap-3 md:grid-cols-4">
          <input className={inputClass} placeholder={tx("Version (ex. 1.4.0)")} value={draft.version} onChange={(event) => setDraft({ ...draft, version: event.target.value })} />
          <select className={inputClass} value={draft.channel} onChange={(event) => setDraft({ ...draft, channel: event.target.value })}><option value="STABLE">{tx("Canal stable")}</option><option value="PILOT">{tx("Canal pilote")}</option></select>
          <input className={inputClass} placeholder={tx("Notes de version")} value={draft.notes} onChange={(event) => setDraft({ ...draft, notes: event.target.value })} />
          <button type="button" className={buttonClass} disabled={busy || !draft.version} onClick={async () => { if (await run("/platform/console/releases", "POST", draft, tx("Version préparée."))) setDraft({ version: "", channel: "STABLE", notes: "" }); }}>{tx("Préparer")}</button>
        </div>
      </Panel>
      {data.releases.map((release) => {
        const failed = release.deployments.filter((row) => row.status === "FAILED" || row.errorCount > 0).length;
        return (
          <Panel key={release.id} title={tr("Version {0}", release.version)} action={<span className="flex items-center gap-2"><Badge status={release.status} /><span className="text-xs text-gray-500">{tr("{0} % · publiée le {1}", release.rolloutPercent, day(release.publishedAt))}</span></span>}>
            {release.notes ? <p className="mb-3 text-sm text-gray-600 dark:text-gray-400">{release.notes}</p> : null}
            {release.status !== "WITHDRAWN" ? (
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <input className={`${inputClass} w-28`} inputMode="numeric" placeholder="%" value={share[release.id] ?? String(Math.min(100, release.rolloutPercent ? release.rolloutPercent * 2 : 10))} onChange={(event) => setShare({ ...share, [release.id]: event.target.value })} />
                <button type="button" className={buttonClass} disabled={busy} onClick={() => run(`/platform/console/releases/${release.id}/rollout`, "POST", { percent: Number(share[release.id] ?? (release.rolloutPercent ? release.rolloutPercent * 2 : 10)) }, tx("Déploiement étendu."))}><Rocket className="h-4 w-4" />{tx("Déployer à ce pourcentage")}</button>
                {release.publishedAt ? <button type="button" className={ghostClass} disabled={busy} onClick={() => { const reason = window.prompt(tx("Motif du retour à la version stable :")); if (reason) void run(`/platform/console/releases/${release.id}/rollback`, "POST", { reason }, tx("Retour à la version stable programmé.")); }}><Undo2 className="h-3 w-3" />{tx("Revenir à la version stable")}</button> : null}
                {failed ? <Badge status="FAILED" label={tr("{0} établissement(s) en erreur", failed)} /> : null}
              </div>
            ) : null}
            <Table head={["Établissement", "Depuis", "État", "Erreurs", ""]} empty="Pas encore déployée." rows={release.deployments.map((row) => [row.clinic.name, row.previousVersion ?? "—", <Badge key="s" status={row.status} />, <span key="e">{row.errorCount}{row.lastError ? <><br /><span className="text-xs text-red-600">{row.lastError}</span></> : null}</span>,
              ["PENDING", "IN_PROGRESS"].includes(row.status) ? <div key="a" className="flex gap-1"><button type="button" className={ghostClass} disabled={busy} onClick={() => run(`/platform/console/deployments/${row.id}`, "PATCH", { status: "SUCCEEDED" }, tx("Déploiement confirmé."))}>{tx("Réussi")}</button><button type="button" className={ghostClass} disabled={busy} onClick={() => { const lastError = window.prompt(tx("Erreur constatée :")); if (lastError) void run(`/platform/console/deployments/${row.id}`, "PATCH", { status: "FAILED", errorCount: 1, lastError }, tx("Échec enregistré.")); }}>{tx("Échec")}</button></div> : "—"])} />
          </Panel>
        );
      })}
      <Panel title="Version installée par établissement">
        <Table head={["Établissement", "Version", "État"]} empty="Aucun établissement." rows={data.versions.map((row) => [row.clinicName, row.version ?? "—", row.upToDate ? <Badge key="u" status="ACTIVE" label={tx("À jour")} /> : <Badge key="b" status="PENDING" label={row.version ? tx("À mettre à jour") : tx("Version inconnue")} />])} />
      </Panel>
    </div>
  );
}
