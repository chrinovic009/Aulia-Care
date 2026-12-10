import { useState } from "react";
import { tx } from "../../../i18n";
import { ClinicSelect, inputClass, moment, Panel, State, Table, useClinics, useConsole } from "./shared";
import { auditActionLabel, auditDetail } from "./audit-labels";

type Data = { actions: string[]; entries: Array<{ id: string; at: string; action: string; actor: string; clinic: string | null; summary: string }> };

/** Onglet 12 — journal d'audit de l'administration plateforme (lecture seule, ajout uniquement). */
export default function Journal() {
  const [action, setAction] = useState("");
  const [clinicId, setClinicId] = useState("");
  const clinics = useClinics();
  const query = new URLSearchParams({ ...(action ? { action } : {}), ...(clinicId ? { clinicId } : {}), limit: "300" }).toString();
  const { data, error, loading, reload } = useConsole<Data>(`/platform/console/journal?${query}`);
  return (
    <Panel title="Journal d’audit" action={<div className="flex gap-2"><select className={`${inputClass} w-64`} value={action} onChange={(event) => setAction(event.target.value)}><option value="">{tx("Toutes les actions")}</option>{(data?.actions ?? []).map((item) => <option key={item} value={item}>{auditActionLabel(item)}</option>)}</select><div className="w-64"><ClinicSelect value={clinicId} onChange={setClinicId} clinics={clinics.data ?? []} allowEmpty="Tous les établissements" /></div></div>}>
      <p className="mb-3 text-sm text-gray-500 dark:text-gray-400">{tx("Création d’établissements, affectations de DG, permissions, abonnements, suspensions, publications de mises à jour, interventions techniques et réglages de sécurité. Le journal ne se modifie pas.")}</p>
      {!data ? <State loading={loading} error={error} onRetry={reload} /> : <Table head={["Date", "Action", "Auteur", "Établissement", "Détail"]} empty="Aucune entrée." rows={data.entries.map((row) => [moment(row.at), auditActionLabel(row.action), row.actor, row.clinic ?? "—", auditDetail(row.summary)])} />}
    </Panel>
  );
}
