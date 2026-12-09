import { useCallback, useEffect, useState } from "react";
import { Activity, AlertTriangle, Clock, RefreshCw } from "lucide-react";
import PageMeta from "../../components/common/PageMeta";
import { AdminPageShell, Panel, StatCard } from "../Administration/adminUi";
import { errorText, ghost, when } from "../Logistique/ui";
import { hasRole, useAuth, type RoleSlug } from "../../context/AuthContext";
import { acknowledgeEws, ESCALATION_LABELS, fetchEwsBoard, type EwsRow } from "../../api/hospitalFlows";
import { tr, tx, txn } from "../../i18n";

const RISK_TONE: Record<string, string> = {
  ELEVE: "bg-rose-600 text-white", MOYEN: "bg-orange-500 text-white", FAIBLE_ALERTE_ROUGE: "bg-amber-400 text-slate-900", FAIBLE: "bg-emerald-100 text-emerald-800",
  INCOMPLET: "bg-slate-200 text-slate-700", NON_APPLICABLE: "bg-slate-100 text-slate-500",
};

/**
 * Early warning board (NEWS2, Royal College of Physicians 2017): every
 * inpatient with the last score computed from the nurses' vital signs, the
 * escalation status and the next observation due. A physician records here
 * what was done for an alert.
 */
export default function AlertePrecoce() {
  const { currentUser } = useAuth();
  const clinician = ["PHYSICIAN", "SURGEON", "ANESTHESIOLOGIST", "MIDWIFE", "MEDICAL_DIRECTOR"].some((role) => hasRole(currentUser, role as RoleSlug));
  const [rows, setRows] = useState<EwsRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [onlyMine, setOnlyMine] = useState(false);

  const load = useCallback(async () => {
    try { setRows(await fetchEwsBoard()); setError(null); } catch (caught) { setError(errorText(caught, "Tableau indisponible.")); }
  }, []);
  useEffect(() => { void load(); const timer = window.setInterval(() => void load(), 60_000); return () => window.clearInterval(timer); }, [load]);

  const acknowledge = async (row: EwsRow) => {
    if (!row.latest) return;
    const response = window.prompt(tr("Conduite tenue pour {0} {1} (examen, traitement, transfert…)", row.patient.lastName, row.patient.firstName))?.trim();
    if (!response) return;
    try { await acknowledgeEws(row.latest.id, response); setMessage("Prise en charge enregistrée."); await load(); } catch (caught) { setError(errorText(caught, "Prise en charge non enregistrée.")); }
  };

  const shown = onlyMine ? rows.filter((row) => row.mine) : rows;
  const waiting = rows.filter((row) => row.latest && ["A_PREVENIR", "PREVENU"].includes(row.latest.escalation)).length;
  const high = rows.filter((row) => row.latest?.risk === "ELEVE").length;
  const overdue = rows.filter((row) => row.overdue).length;

  return (
    <AdminPageShell title={tx("Alerte précoce (NEWS2)")} subtitle={tx("Score calculé automatiquement à chaque prise de constantes ; le médecin du patient (puis le médecin de garde) est prévenu dès que le risque monte.")}
      actions={<button className={ghost} onClick={() => void load()}><RefreshCw size={16} /></button>}>
      <PageMeta title={tx("Alerte précoce")} description={tx("Score NEWS2 des patients hospitalisés")} />
      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{txn(error)}</p>}
      {message && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">{txn(message)}</p>}
      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard icon={<AlertTriangle size={18} />} tone="red" label={tx("Alertes en attente de prise en charge")} value={waiting} />
        <StatCard icon={<Activity size={18} />} tone="amber" label={tx("Risque élevé (≥ 7)")} value={high} />
        <StatCard icon={<Clock size={18} />} label={tx("Constantes en retard")} value={overdue} />
      </div>
      <Panel title={tx("Patients hospitalisés")} subtitle={tx("NEWS2 ne s’applique pas avant 16 ans ni pendant la grossesse et le post-partum : utiliser la surveillance pédiatrique ou obstétricale du service.")}>
        {clinician && <label className="mb-3 flex items-center gap-2 text-sm"><input type="checkbox" checked={onlyMine} onChange={(event) => setOnlyMine(event.target.checked)} /> {tx("Seulement mes patients")}</label>}
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-slate-500"><th className="p-2">{tx("Patient")}</th><th className="p-2">{tx("Service · lit")}</th><th className="p-2">{tx("Score")}</th><th className="p-2">{tx("Dernières constantes")}</th><th className="p-2">{tx("Prochaines")}</th><th className="p-2">{tx("Escalade")}</th><th className="p-2" /></tr></thead>
            <tbody>
              {shown.map((row) => (
                <tr key={row.stayId} className="border-t border-slate-100 dark:border-slate-800">
                  <td className="p-2 font-semibold">{txn(row.patient.lastName)} {txn(row.patient.firstName)}{row.scale2 && <span className="ml-1 rounded bg-sky-100 px-1 text-[10px] text-sky-800">{tx("SpO₂ éch. 2")}</span>}</td>
                  <td className="p-2">{txn(row.unit) ?? "—"}{row.bed ? ` · ${row.bed}` : ""}</td>
                  <td className="p-2">{row.latest ? <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${RISK_TONE[row.latest.risk] ?? "bg-slate-100"}`}>{txn(row.latest.score) ?? "?"} · {txn(row.latest.riskLabel)}</span> : <span className="text-xs text-slate-400">{tx("Aucune mesure")}</span>}
                    {row.latest && row.latest.missing.length > 0 && <p className="mt-1 text-[11px] text-amber-700">{tx("Manque :")} {txn(row.latest.missing.join(", "))}</p>}</td>
                  <td className="p-2 text-xs">{txn(when(row.latest?.observedAt))}</td>
                  <td className={`p-2 text-xs ${row.overdue ? "font-semibold text-rose-600" : ""}`}>{row.latest?.nextObservationDue ? txn(when(row.latest.nextObservationDue)) : "—"}{row.overdue ? tx(" · en retard") : ""}</td>
                  <td className="p-2 text-xs">{row.latest ? txn(ESCALATION_LABELS[row.latest.escalation]) ?? txn(row.latest.escalation) : "—"}</td>
                  <td className="p-2">{clinician && row.latest && ["A_PREVENIR", "PREVENU"].includes(row.latest.escalation) && <button className={ghost} onClick={() => void acknowledge(row)}>{tx("Prendre en charge")}</button>}</td>
                </tr>
              ))}
              {!shown.length && <tr><td colSpan={7} className="p-4 text-center text-xs text-slate-500">{tx("Aucun patient hospitalisé.")}</td></tr>}
            </tbody>
          </table>
        </div>
      </Panel>
    </AdminPageShell>
  );
}
