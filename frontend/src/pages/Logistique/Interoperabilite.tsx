import { useCallback, useEffect, useState } from "react";
import { Copy, RefreshCw, Upload } from "lucide-react";
import PageMeta from "../../components/common/PageMeta";
import { AdminPageShell, Panel } from "../Administration/adminUi";
import { apiFetch } from "../../config/api";
import { useAuth } from "../../context/AuthContext";
import { btn, errorText, ghost, input, post } from "./ui";
import { PatientSearch } from "../Unites/shared";
import { code39Bars } from "../Accueil/code39";
import { appLocale, tr, tx, txn } from "../../i18n";

type Item = { AccessionNumber: string; PatientID: string; PatientName: string; PatientBirthDate: string; PatientSex: string; Modality: string; ScheduledProcedureStepStartDate: string; RequestedProcedureDescription: string; RequestedProcedurePriority: string; hl7?: string };

/** Interopérabilité : liste de travail des modalités d'imagerie (DICOM MWL / HL7 ORM) et import des résultats d'automates (HL7 ORU). */
export default function Interoperabilite() {
  const { currentUser } = useAuth();
  const role = currentUser?.primaryRole ?? "";
  const imaging = ["RADIOLOGY_TECHNICIAN", "RADIOLOGIST", "ADMIN", "SUPER_ADMIN"].includes(role);
  const lab = ["LAB_TECHNICIAN", "LAB_MANAGER"].includes(role);
  const [items, setItems] = useState<Item[]>([]);
  const [message, setMessage] = useState("");
  const [result, setResult] = useState<{ matched: Array<{ specimen: string; results: number }>; unmatched: string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => { if (!imaging) return; try { setItems((await apiFetch<{ items: Item[] }>("/interop/imaging-worklist?format=hl7")).items); setError(null); } catch (caught) { setError(errorText(caught, "Liste indisponible.")); } }, [imaging]);
  useEffect(() => { void load(); }, [load]);
  const [label, setLabel] = useState<{ specimen: string; patient: string; tube: string; copies: number }>({ specimen: "", patient: "", tube: "Tube sec", copies: 1 });
  const readFile = (file?: File) => { if (file) void file.text().then(setMessage); };

  return (
    <AdminPageShell title={tx("Interopérabilité des équipements")} subtitle={tx("Liste de travail des modalités d’imagerie (attributs DICOM MWL et messages HL7 ORM^O01 à transmettre à la passerelle) et import des résultats d’automates de laboratoire (HL7 ORU^R01), enregistrés en attente de validation.")} actions={<button className={ghost} onClick={() => void load()}><RefreshCw size={16} /></button>}>
      <PageMeta title={tx("Interopérabilité")} description={tx("Worklist et import HL7")} />
      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{txn(error)}</p>}
      {imaging && (
        <Panel title={tx("Liste de travail des modalités")} subtitle={tx("La passerelle DICOM (ou le technicien) récupère ces examens ; le numéro d’accès relie l’image à la demande.")}>
          <table className="w-full text-sm"><thead><tr className="text-left text-slate-500"><th>{tx("N° d’accès")}</th><th>{tx("Patient")}</th><th>{tx("Naissance")}</th><th>{tx("Modalité")}</th><th>{tx("Examen")}</th><th>{tx("Date")}</th><th /></tr></thead>
            <tbody>{items.map((item) => (
              <tr key={item.AccessionNumber} className="border-t border-slate-100 dark:border-slate-800"><td className="py-1 font-mono text-xs">{txn(item.AccessionNumber)}</td><td>{txn(item.PatientName.replace("^", " "))}</td><td>{txn(item.PatientBirthDate)}</td><td>{txn(item.Modality)}</td><td>{txn(item.RequestedProcedureDescription)}</td><td>{txn(item.ScheduledProcedureStepStartDate)}{item.RequestedProcedurePriority === "STAT" ? tx(" · URGENT") : ""}</td>
                <td><button className={ghost} title={tx("Copier le message HL7")} onClick={() => void navigator.clipboard.writeText(item.hl7 ?? "")}><Copy size={14} /></button></td></tr>
            ))}</tbody></table>
        </Panel>
      )}
      {lab && (
        <Panel title={tx("Étiquettes de tubes (code-barres)")} subtitle={tx("Le code imprimé est l’étiquette d’échantillon que l’automate renvoie dans ses résultats.")}>
          <div className="grid gap-2 sm:grid-cols-4 print:hidden">
            <input className={input} placeholder={tx("N° d’échantillon (ex. S-0042)")} value={label.specimen} onChange={(e) => setLabel({ ...label, specimen: e.target.value.toUpperCase() })} />
            <div className="sm:col-span-2">{label.patient ? <p className="text-sm">{txn(label.patient)} <button className="underline" onClick={() => setLabel({ ...label, patient: "" })}>{tx("changer")}</button></p> : <PatientSearch onPick={(p) => setLabel({ ...label, patient: `${p.lastName} ${p.firstName}${p.dateOfBirth ? ` · ${new Date(p.dateOfBirth).toLocaleDateString(appLocale())}` : ""}` })} />}</div>
            <select className={input} value={label.tube} onChange={(e) => setLabel({ ...label, tube: e.target.value })}>{["Tube sec", "EDTA (violet)", "Citrate (bleu)", "Héparine (vert)", "Fluorure (gris)", "Urines", "Selles"].map((t) => <option key={t}>{txn(t)}</option>)}</select>
          </div>
          <button className={`${btn} mt-2 print:hidden`} disabled={!label.specimen || !label.patient} onClick={() => window.print()}>{tx("Imprimer l’étiquette")}</button>
          {label.specimen && label.patient && txn((() => { const { bars, width } = code39Bars(label.specimen); return (
            <div className="mt-3 inline-block w-[50mm] border border-slate-400 bg-white p-1 text-[9px] leading-tight text-black">
              <p className="font-bold">{txn(label.patient)}</p>
              <svg viewBox={`0 0 ${width} 30`} className="h-8 w-full" preserveAspectRatio="none">{bars.map((bar, i) => <rect key={i} x={bar.x} y={0} width={bar.w} height={30} fill="black" />)}</svg>
              <p className="flex justify-between font-mono"><span>{txn(label.specimen)}</span><span>{txn(label.tube)}</span></p>
            </div>); })())}
        </Panel>
      )}
      {lab && (
        <Panel title={tx("Importer les résultats d’un automate (HL7 ORU^R01)")} subtitle={tx("Chaque OBR est rapproché de l’échantillon par son étiquette ; les résultats arrivent « en attente » et suivent la validation technique puis biologique.")}>
          <input type="file" accept=".hl7,.txt" onChange={(e) => readFile(e.target.files?.[0])} className="mb-2 text-sm" />
          <textarea className="h-48 w-full rounded-lg border border-slate-200 p-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950" placeholder={tx("MSH|^~\\&|…")} value={message} onChange={(e) => setMessage(e.target.value)} />
          <button className={`${btn} mt-2`} disabled={!message.trim()} onClick={() => void post<typeof result>("/interop/lab-results/hl7", { message }).then((r) => { setResult(r); setError(null); }).catch((e) => setError(errorText(e, "Import impossible.")))}><Upload size={16} /> {tx("Importer")}</button>
          {result && <p className="mt-2 text-sm">{result.matched.length} {tx("échantillon(s) rapproché(s) (")}{txn(result.matched.reduce((s, m) => s + m.results, 0))} {tx("résultats) ·")} {result.unmatched.length ? tr("non trouvés : {0}", result.unmatched.join(", ")) : tx("aucun échantillon inconnu")}</p>}
        </Panel>
      )}
    </AdminPageShell>
  );
}
