import { useCallback, useEffect, useMemo, useState } from "react";
import { Download, FileSpreadsheet, RefreshCw, Save, Settings } from "lucide-react";
import PageMeta from "../../components/common/PageMeta";
import { AdminPageShell, Panel, StatCard } from "../Administration/adminUi";
import { apiFetch } from "../../config/api";
import { useAuth } from "../../context/AuthContext";
import { appLocale, tx, txn } from "../../i18n";

type Value = { code: string; section: string; label: string; value: number };
type Report = { period: string; values: Value[]; topDiagnoses: Array<{ label: string; count: number }>; quality: { diagnosesWithoutIcd: number; diagnoses: number } };
type Mapping = Record<string, { dataElement: string; categoryOptionCombo?: string }>;

const input = "h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm dark:border-slate-700 dark:bg-slate-950";
const ghost = "inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200";
const btn = "inline-flex items-center gap-2 rounded-lg bg-aulia-teal px-3 py-2 text-sm font-semibold text-white disabled:opacity-50";
const lastMonth = () => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); return d.toISOString().slice(0, 7); };
const download = (filename: string, csv: string) => {
  const url = URL.createObjectURL(new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a"); link.href = url; link.download = filename; link.click(); URL.revokeObjectURL(url);
};

/** Rapport mensuel SNIS (RDC) et export DHIS2. */
export default function RapportSnis() {
  const { currentUser } = useAuth();
  const canEdit = ["ADMIN", "SUPER_ADMIN", "MEDICAL_DIRECTOR"].includes(currentUser?.primaryRole ?? "");
  const [month, setMonth] = useState(lastMonth());
  const [report, setReport] = useState<Report | null>(null);
  const [orgUnit, setOrgUnit] = useState("");
  const [mapping, setMapping] = useState<Mapping>({});
  const [showMapping, setShowMapping] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [r, s] = await Promise.all([apiFetch<Report>(`/snis/report?month=${month}`), apiFetch<{ orgUnit: string | null; mapping: Mapping }>("/snis/settings")]);
      setReport(r); setOrgUnit(s.orgUnit ?? ""); setMapping(s.mapping ?? {}); setError(null);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Chargement impossible."); }
  }, [month]);
  useEffect(() => { void load(); }, [load]);
  const sections = useMemo(() => [...new Set(report?.values.map((row) => row.section) ?? [])], [report]);
  const exportCsv = async (format: "aulia" | "dhis2") => {
    try {
      const result = await apiFetch<{ filename: string; csv: string; unmapped: string[] }>(`/snis/export?month=${month}&format=${format}`);
      download(result.filename, result.csv);
      setMessage(format === "dhis2" && result.unmapped.length ? `Export DHIS2 téléchargé. ${result.unmapped.length} indicateur(s) non mappé(s) non exportés : ${result.unmapped.slice(0, 8).join(", ")}${result.unmapped.length > 8 ? "…" : ""}` : "Export téléchargé.");
      setError(null);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Export impossible."); }
  };
  const save = async () => {
    try { await apiFetch("/snis/settings", { method: "PUT", body: JSON.stringify({ orgUnit, mapping }) }); setMessage("Paramètres DHIS2 enregistrés."); setError(null); } catch (caught) { setError(caught instanceof Error ? caught.message : "Enregistrement impossible."); }
  };
  const setTarget = (code: string, key: "dataElement" | "categoryOptionCombo", value: string) => setMapping((current) => ({ ...current, [code]: { ...(current[code] ?? { dataElement: "" }), [key]: value } }));

  return (
    <AdminPageShell title={tx("Rapport SNIS / DHIS2")} subtitle={tx("Rapport mensuel du système national d’information sanitaire calculé à partir des dossiers de l’établissement : consultations par âge et sexe, hospitalisation, maternité, vaccination, maladies prioritaires, décès.")}
      actions={<><button className={ghost} onClick={() => void exportCsv("aulia")}><Download size={16} /> {tx("CSV lisible")}</button><button className={btn} onClick={() => void exportCsv("dhis2")}><FileSpreadsheet size={16} /> {tx("Export DHIS2")}</button><button className={ghost} onClick={() => void load()}><RefreshCw size={16} /></button></>}>
      <PageMeta title={tx("Rapport SNIS")} description={tx("Rapport mensuel SNIS et export DHIS2")} />
      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{txn(error)}</p>}
      {message && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">{txn(message)}</p>}
      <div className="flex flex-wrap items-end gap-3 text-sm">
        <label>{tx("Mois")} <input className={input} type="month" value={month} onChange={(e) => setMonth(e.target.value)} /></label>
        <button className={ghost} onClick={() => setShowMapping(!showMapping)}><Settings size={16} /> {tx("Correspondance DHIS2")}</button>
      </div>
      {report && (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <StatCard icon={<FileSpreadsheet size={18} />} label={tx("Période")} value={report.period} />
            <StatCard icon={<FileSpreadsheet size={18} />} label={tx("Indicateurs")} value={report.values.length} />
            <StatCard icon={<FileSpreadsheet size={18} />} tone={report.quality.diagnosesWithoutIcd ? "amber" : "green"} label={tx("Diagnostics sans code CIM-10")} value={`${report.quality.diagnosesWithoutIcd} / ${report.quality.diagnoses}`} hint={tx("Un diagnostic sans code n’est pas compté dans les maladies prioritaires.")} />
          </div>
          {showMapping && (
            <Panel title={tx("Correspondance avec DHIS2")} subtitle={tx("Unité d’organisation de l’établissement et, pour chaque indicateur, l’identifiant de l’élément de données (et la combinaison de catégories) de votre instance DHIS2.")}>
              <label className="mb-3 block text-sm">{tx("Unité d’organisation (orgUnit)")} <input className={input} value={orgUnit} disabled={!canEdit} onChange={(e) => setOrgUnit(e.target.value)} /></label>
              <div className="max-h-96 overflow-y-auto">
                <table className="w-full text-sm">
                  <thead><tr className="text-left text-slate-500"><th>{tx("Code")}</th><th>{tx("Indicateur")}</th><th>{tx("Élément de données")}</th><th>{tx("Combinaison de catégories")}</th></tr></thead>
                  <tbody>{report.values.map((row) => (
                    <tr key={row.code} className="border-t border-slate-100 dark:border-slate-800">
                      <td className="font-mono text-xs">{txn(row.code)}</td><td>{txn(row.label)}</td>
                      <td><input className={input} disabled={!canEdit} value={mapping[row.code]?.dataElement ?? ""} onChange={(e) => setTarget(row.code, "dataElement", e.target.value)} /></td>
                      <td><input className={input} disabled={!canEdit} value={mapping[row.code]?.categoryOptionCombo ?? ""} onChange={(e) => setTarget(row.code, "categoryOptionCombo", e.target.value)} /></td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
              {canEdit && <button className={`${btn} mt-3`} onClick={() => void save()}><Save size={16} /> {tx("Enregistrer")}</button>}
            </Panel>
          )}
          <div className="grid gap-4 lg:grid-cols-2">
            {sections.map((section) => (
              <Panel key={section} title={txn(section)}>
                <table className="w-full text-sm"><tbody>{report.values.filter((row) => row.section === section).map((row) => (
                  <tr key={row.code} className="border-t border-slate-100 dark:border-slate-800"><td className="py-1">{txn(row.label)}</td><td className="text-right font-semibold">{txn(row.value.toLocaleString(appLocale()))}</td></tr>
                ))}</tbody></table>
              </Panel>
            ))}
            <Panel title={tx("Dix diagnostics les plus fréquents")}>
              {report.topDiagnoses.length ? report.topDiagnoses.map((row) => <p key={row.label} className="flex justify-between text-sm"><span>{txn(row.label)}</span><b>{txn(row.count)}</b></p>) : <p className="text-sm text-slate-500">{tx("Aucun diagnostic sur la période.")}</p>}
            </Panel>
          </div>
        </>
      )}
    </AdminPageShell>
  );
}
