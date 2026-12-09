import { useCallback, useEffect, useState } from "react";
import PageBreadcrumb from "../../components/common/PageBreadCrumb";
import PageMeta from "../../components/common/PageMeta";
import { apiFetch } from "../../config/api";
import type { ImagingRequestItem } from "../../api/imaging";
import ReportEditor from "./ReportEditor";
import { tx, txn } from "../../i18n";

const groups = [
  { title: "Prescription & validation", states: ["REQUESTED", "SCHEDULED"] },
  { title: "Acquisition / PACS", states: ["IN_PROGRESS"] },
  { title: "Interprétation & résultat", states: ["COMPLETED", "VERIFIED"] },
];

export default function WorkflowRadio() {
  const [items, setItems] = useState<ImagingRequestItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [reportId, setReportId] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setItems(await apiFetch<ImagingRequestItem[]>("/imaging"));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Workflow indisponible.");
    }
  }, []);
  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 15000);
    return () => window.clearInterval(timer);
  }, [load]);
  const selected = items.find((item) => item.id === reportId) || null;

  return (
    <div className="min-h-screen bg-slate-50 p-4 dark:bg-slate-950 sm:p-6">
      <PageMeta title={tx("Radiologie | Workflow PACS RIS")} description={tx("Workflow RIS connecté à la base")} />
      <PageBreadcrumb pageTitle={tx("Workflow PACS / RIS")} />
      <section className="rounded-xl bg-slate-900 p-6 text-white">
        <h1 className="text-2xl font-semibold">{tx("Workflow PACS / RIS")}</h1>
        <p className="mt-2 text-sm text-slate-300">{tx("Les statuts affichés proviennent des demandes enregistrées ; l’intégration DICOM utilisera les références PACS réelles.")}</p>
      </section>
      {error && <p className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{txn(error)}</p>}
      <div className="mt-5 grid gap-4 lg:grid-cols-3">
        {groups.map((group) => (
          <section key={group.title} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <h2 className="font-semibold text-slate-900 dark:text-white">{txn(group.title)}</h2>
            <div className="mt-4 space-y-3">
              {items.filter((item) => group.states.includes(item.status)).map((item) => (
                <article key={item.id} className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                  <p className="font-medium">{txn(item.patient.lastName)} {txn(item.patient.firstName)}</p>
                  <p className="text-sm text-slate-600 dark:text-slate-300">{txn(item.imagingCatalogue?.name) || txn(item.bodyPart)} · {txn(item.modality)}</p>
                  <p className="mt-2 text-xs font-semibold text-blue-600">{txn(item.status)}{item.report?.verified ? tx(" · Rapport validé") : ""}</p>
                  {(item.status === "COMPLETED" || item.status === "VERIFIED") && (
                    <button type="button" onClick={() => setReportId(item.id)} className="mt-3 min-h-10 w-full rounded-lg border border-aulia-teal px-3 py-2 text-sm font-semibold text-aulia-teal hover:bg-teal-50 dark:hover:bg-teal-950">
                      {item.report?.verified ? tx("Consulter le compte rendu") : item.report ? tx("Reprendre le compte rendu") : tx("Rédiger le compte rendu")}
                    </button>
                  )}
                </article>
              ))}
              {!items.some((item) => group.states.includes(item.status)) && <p className="text-sm text-slate-500">{tx("Aucune demande à cette étape.")}</p>}
            </div>
          </section>
        ))}
      </div>
      {selected && <ReportEditor item={selected} onClose={() => setReportId(null)} onChanged={load} />}
    </div>
  );
}
