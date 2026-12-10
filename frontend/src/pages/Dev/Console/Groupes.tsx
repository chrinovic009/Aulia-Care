import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { tx } from "../../../i18n";
import { Badge, buttonClass, ClinicSelect, Feedback, ghostClass, inputClass, Panel, State, Table, useAction, useClinics, useConsole } from "./shared";

type Group = { id: string; name: string; code: string | null; description: string | null; headquartersClinicId: string | null; status: string; members: Array<{ clinicId: string; role: string; clinic: { name: string; establishmentType: string; status: string } }> };
const ROLES: Record<string, string> = { CENTRAL_HOSPITAL: "Hôpital central", HOSPITAL: "Hôpital", CLINIC: "Clinique", DIAGNOSTIC_CENTER: "Centre de diagnostic", PHARMACY: "Pharmacie", HEALTH_CENTER: "Centre de santé", MEMBER: "Membre" };

/** Onglet 3 — organisations multi-établissements. Le regroupement ne partage jamais les données médicales. */
export default function Groupes() {
  const { data, error, loading, reload } = useConsole<Group[]>("/platform/console/groups");
  const clinics = useClinics();
  const { busy, message, run } = useAction(reload);
  const [form, setForm] = useState({ name: "", code: "", description: "", headquartersClinicId: "" });
  const [member, setMember] = useState<Record<string, { clinicId: string; role: string }>>({});
  const clinicName = (id: string | null) => clinics.data?.find((clinic) => clinic.id === id)?.name ?? "—";
  return (
    <div className="space-y-6">
      <p className="rounded-lg bg-blue-50 px-3 py-2 text-sm text-blue-800 dark:bg-blue-500/10 dark:text-blue-300">{tx("Un groupe organise la direction de plusieurs établissements. Chaque établissement garde ses propres dossiers : le regroupement ne rend aucune donnée médicale commune.")}</p>
      <Feedback message={message} />
      <Panel title="Nouveau groupe hospitalier">
        <div className="grid gap-3 md:grid-cols-4">
          <input className={inputClass} placeholder={tx("Nom du groupe")} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
          <input className={inputClass} placeholder={tx("Code (facultatif)")} value={form.code} onChange={(event) => setForm({ ...form, code: event.target.value })} />
          <ClinicSelect value={form.headquartersClinicId} onChange={(id) => setForm({ ...form, headquartersClinicId: id })} clinics={clinics.data ?? []} allowEmpty="Siège de la direction générale (facultatif)" />
          <button type="button" className={buttonClass} disabled={busy || !form.name.trim()} onClick={async () => { if (await run("/platform/console/groups", "POST", form, tx("Groupe créé."))) setForm({ name: "", code: "", description: "", headquartersClinicId: "" }); }}><Plus className="h-4 w-4" />{tx("Créer")}</button>
        </div>
        <textarea className={`${inputClass} mt-3 h-20 py-2`} placeholder={tx("Description")} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} />
      </Panel>
      {!data ? <State loading={loading} error={error} onRetry={reload} /> : data.map((group) => {
        const draft = member[group.id] ?? { clinicId: "", role: "MEMBER" };
        return (
          <Panel key={group.id} title={group.name} action={<span className="flex items-center gap-2 text-xs text-gray-500"><Badge status={group.status} />{tx("Direction générale :")} {clinicName(group.headquartersClinicId)}</span>}>
            {group.description ? <p className="mb-3 text-sm text-gray-600 dark:text-gray-400">{group.description}</p> : null}
            <Table head={["Établissement", "Rôle dans le groupe", "Accès", ""]} empty="Aucun établissement rattaché." rows={group.members.map((row) => [row.clinic.name, tx(ROLES[row.role] ?? row.role), <Badge key="s" status={row.clinic.status} />, <button key="r" type="button" className={ghostClass} disabled={busy} onClick={() => run(`/platform/console/groups/${group.id}/members/${row.clinicId}`, "DELETE", undefined, tx("Établissement retiré du groupe."))}><Trash2 className="h-3 w-3" />{tx("Retirer")}</button>])} />
            <div className="mt-3 grid gap-3 md:grid-cols-3">
              <ClinicSelect value={draft.clinicId} onChange={(id) => setMember({ ...member, [group.id]: { ...draft, clinicId: id } })} clinics={clinics.data ?? []} />
              <select className={inputClass} value={draft.role} onChange={(event) => setMember({ ...member, [group.id]: { ...draft, role: event.target.value } })}>{Object.entries(ROLES).map(([key, label]) => <option key={key} value={key}>{tx(label)}</option>)}</select>
              <button type="button" className={buttonClass} disabled={busy || !draft.clinicId} onClick={() => run(`/platform/console/groups/${group.id}/members`, "POST", draft, tx("Établissement rattaché."))}>{tx("Rattacher")}</button>
            </div>
          </Panel>
        );
      })}
    </div>
  );
}
