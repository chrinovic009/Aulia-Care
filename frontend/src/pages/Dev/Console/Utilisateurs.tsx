import { useState } from "react";
import { History, ShieldOff, UserPlus } from "lucide-react";
import { tr, tx } from "../../../i18n";
import { Badge, buttonClass, ClinicSelect, Feedback, ghostClass, inputClass, moment, Panel, State, Table, useAction, useClinics, useConsole } from "./shared";
import { apiFetch } from "../../../config/api";

type Assignment = { id: string; clinicId: string; clinicName: string | null; functions: string[]; isMain: boolean };
type Admin = { id: string; displayName: string; email: string; username: string; status: string; primaryRole: string; clinicId: string | null; clinicName: string | null; assignments: Assignment[] };
type Data = { functions: string[]; administrators: Admin[] };
const FUNCTION_LABELS: Record<string, string> = { DIRECTION: "Direction", FINANCE: "Finance", RH: "Ressources humaines", MEDICAL: "Direction médicale", QUALITE: "Qualité", LOGISTIQUE: "Logistique", TECHNIQUE: "Technique" };
const emptyAccount = { clinicId: "", firstName: "", lastName: "", email: "", username: "", phone: "", password: "" };

/**
 * Onglet 4 — DG et administrateurs. Les droits sont donnés par établissement
 * et par fonction : un DG affecté à trois établissements n'atteint pas un quatrième.
 */
export default function Utilisateurs() {
  const { data, error, loading, reload } = useConsole<Data>("/platform/console/administrators");
  const clinics = useClinics();
  const { busy, message, setMessage, run } = useAction(reload);
  const [account, setAccount] = useState(emptyAccount);
  const [assign, setAssign] = useState<{ userId: string; clinicId: string; functions: string[]; isMain: boolean }>({ userId: "", clinicId: "", functions: ["DIRECTION"], isMain: false });
  const [history, setHistory] = useState<{ name: string; rows: Array<{ id: string; at: string; action: string; summary: string }> } | null>(null);

  const createAccount = async () => {
    const { clinicId, phone, ...rest } = account;
    const body = phone.trim() ? { ...rest, phone: phone.trim() } : rest;
    if (await run(`/platform/provisioning/clinics/${clinicId}/super-admin`, "POST", body, tx("Compte DG créé pour son établissement principal."))) setAccount(emptyAccount);
  };
  const changeStatus = (admin: Admin, status: string) => {
    const reason = window.prompt(tx("Motif (conservé dans le journal d’audit) :"));
    if (reason) void run(`/platform/console/accounts/${admin.id}/status`, "PATCH", { status, reason }, tr("Compte de {0} mis à jour.", admin.displayName));
  };
  const showHistory = async (admin: Admin) => {
    try { setHistory({ name: admin.displayName, rows: await apiFetch(`/platform/console/accounts/${admin.id}/history`) }); } catch { setMessage({ kind: "error", text: tx("Historique indisponible.") }); }
  };

  return (
    <div className="space-y-6">
      <Feedback message={message} />
      <Panel title="Créer un compte DG">
        <p className="mb-3 text-sm text-gray-500 dark:text-gray-400">{tx("Le compte est créé dans son établissement principal (couches déjà activées). Le mot de passe saisi est provisoire et n’est jamais réaffiché.")}</p>
        <div className="grid gap-3 md:grid-cols-4">
          <ClinicSelect value={account.clinicId} onChange={(id) => setAccount({ ...account, clinicId: id })} clinics={clinics.data ?? []} />
          {(["firstName", "lastName", "email", "username", "phone"] as const).map((field) => (
            <input key={field} className={inputClass} placeholder={tx({ firstName: "Prénom", lastName: "Nom", email: "E-mail", username: "Identifiant", phone: "Téléphone" }[field])} value={account[field]} onChange={(event) => setAccount({ ...account, [field]: event.target.value })} />
          ))}
          <input className={inputClass} type="password" autoComplete="new-password" placeholder={tx("Mot de passe provisoire")} value={account.password} onChange={(event) => setAccount({ ...account, password: event.target.value })} />
          <button type="button" className={buttonClass} disabled={busy || !account.clinicId || !account.email || !account.password} onClick={createAccount}><UserPlus className="h-4 w-4" />{tx("Créer")}</button>
        </div>
      </Panel>
      <Panel title="Affecter un DG à un établissement">
        <div className="grid gap-3 md:grid-cols-3">
          <select className={inputClass} value={assign.userId} onChange={(event) => setAssign({ ...assign, userId: event.target.value })}>
            <option value="">{tx("Choisir un compte de direction")}</option>
            {(data?.administrators ?? []).map((admin) => <option key={admin.id} value={admin.id}>{admin.displayName} — {admin.clinicName ?? "—"}</option>)}
          </select>
          <ClinicSelect value={assign.clinicId} onChange={(id) => setAssign({ ...assign, clinicId: id })} clinics={clinics.data ?? []} />
          <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300"><input type="checkbox" checked={assign.isMain} onChange={(event) => setAssign({ ...assign, isMain: event.target.checked })} />{tx("Établissement principal")}</label>
        </div>
        <div className="mt-3 flex flex-wrap gap-3">
          {(data?.functions ?? []).map((fn) => (
            <label key={fn} className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
              <input type="checkbox" checked={assign.functions.includes(fn)} onChange={() => setAssign({ ...assign, functions: assign.functions.includes(fn) ? assign.functions.filter((item) => item !== fn) : [...assign.functions, fn] })} />{tx(FUNCTION_LABELS[fn] ?? fn)}
            </label>
          ))}
        </div>
        <button type="button" className={`${buttonClass} mt-3`} disabled={busy || !assign.userId || !assign.clinicId || !assign.functions.length} onClick={() => run("/platform/console/directors", "POST", assign, tx("Périmètre du DG mis à jour."))}>{tx("Enregistrer le périmètre")}</button>
      </Panel>
      <Panel title="Comptes de direction">
        {!data ? <State loading={loading} error={error} onRetry={reload} /> : (
          <Table head={["Compte", "Établissement d’origine", "Périmètre (établissement · fonctions)", "État", ""]} empty="Aucun compte de direction." rows={data.administrators.map((admin) => [
            <span key="n">{admin.displayName}<br /><span className="text-xs text-gray-500">{admin.email} · {admin.primaryRole}</span></span>,
            admin.clinicName ?? "—",
            <div key="a" className="space-y-1">{admin.assignments.length ? admin.assignments.map((row) => (
              <div key={row.id} className="flex flex-wrap items-center gap-2 text-xs">
                <span>{row.isMain ? "★ " : ""}{row.clinicName}</span><span className="text-gray-500">{row.functions.map((fn) => tx(FUNCTION_LABELS[fn] ?? fn)).join(", ")}</span>
                <button type="button" className={ghostClass} disabled={busy} onClick={() => run(`/platform/console/directors/${row.id}`, "DELETE", undefined, tx("Établissement retiré du périmètre."))}>{tx("Retirer")}</button>
              </div>
            )) : <span className="text-xs text-gray-500">{tx("Aucune affectation DG")}</span>}</div>,
            <Badge key="s" status={admin.status} />,
            <div key="x" className="flex flex-wrap gap-1">
              {admin.status === "ACTIVE"
                ? <><button type="button" className={ghostClass} disabled={busy} onClick={() => changeStatus(admin, "SUSPENDED")}><ShieldOff className="h-3 w-3" />{tx("Suspendre")}</button><button type="button" className={ghostClass} disabled={busy} onClick={() => changeStatus(admin, "REVOKED")}>{tx("Révoquer")}</button></>
                : <button type="button" className={ghostClass} disabled={busy} onClick={() => changeStatus(admin, "ACTIVE")}>{tx("Réactiver")}</button>}
              <button type="button" className={ghostClass} onClick={() => void showHistory(admin)}><History className="h-3 w-3" />{tx("Historique")}</button>
            </div>,
          ])} />
        )}
      </Panel>
      {history ? (
        <Panel title={tr("Historique d’administration — {0}", history.name)} action={<button type="button" className={ghostClass} onClick={() => setHistory(null)}>{tx("Fermer")}</button>}>
          <Table head={["Date", "Action", "Détail"]} empty="Aucun événement." rows={history.rows.map((row) => [moment(row.at), row.action, row.summary])} />
        </Panel>
      ) : null}
    </div>
  );
}
