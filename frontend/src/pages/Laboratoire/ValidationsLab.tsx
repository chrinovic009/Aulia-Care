import { BRAND_PRINT_FONT_CSS } from "../../config/brand";
import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, ClipboardList, Printer, RefreshCw, ShieldCheck } from "lucide-react";
import PageBreadcrumb from "../../components/common/PageBreadCrumb";
import PageMeta from "../../components/common/PageMeta";
import { AdminPageShell, DataTable, Panel, StatCard, formatDate } from "../Administration/adminUi";
import { apiFetch } from "../../config/api";
import { useAuth } from "../../context/AuthContext";
import { useRealtime } from "../../context/RealtimeContext";
import { documentIdentityLine, documentLegalLine, documentLogoUrl, getClinicDocumentBranding } from "../../utils/clinicDocumentBranding";
import { tx, txn } from "../../i18n";

type ValidationItem = {
  id: string;
  requestId: string;
  patientName: string;
  testName: string;
  technicianName?: string | null;
  submittedAt?: string | null;
  technicalValidationAt?: string | null;
  elapsedMinutes?: number | null;
  priority?: string | null;
  status: string;
  resultStatus?: string | null;
  resultId?: string | null;
  resultName?: string | null;
  patientAge?: number | null;
  patientGender?: string | null;
  prescriberName?: string | null;
  serviceName?: string | null;
  prescriptionDate?: string | null;
  parameters?: Array<{
    id: string;
    name: string;
    value?: string | null;
    unit?: string | null;
    referenceRange?: string | null;
    interpretation?: string | null;
    outOfRange?: boolean | null;
  }>;
  validations?: Array<{
    id: string;
    decision: string;
    decisionDate?: string | null;
    validatorName?: string | null;
    technicianName?: string | null;
    comment?: string | null;
    observations?: string | null;
    instructions?: string | null;
    version?: number | null;
  }>;
  decision?: {
    decision?: string | null;
    decisionDate?: string | null;
    validatorName?: string | null;
    observations?: string | null;
    instructions?: string | null;
    reason?: string | null;
  } | null;
};

type ValidationResponse = {
  isManager: boolean;
  items: ValidationItem[];
};

type ValidationDecision = "VALIDATE" | "REJECT" | "CORRECTION";

const isManagerRole = (role?: string | null) => role === "LAB_MANAGER" || role === "ADMIN";

export default function ValidationsLab() {
  const { currentUser } = useAuth();
  const { socket } = useRealtime();
  const [items, setItems] = useState<ValidationItem[]>([]);
  const [selectedItem, setSelectedItem] = useState<ValidationItem | null>(null);
  const [selectedValidationId, setSelectedValidationId] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [decision, setDecision] = useState<ValidationDecision>("VALIDATE");
  const [reason, setReason] = useState("");
  const [observations, setObservations] = useState("");
  const [instructions, setInstructions] = useState("");
  const [priority, setPriority] = useState("HIGH");
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [pendingSearch, setPendingSearch] = useState("");
  const [historySearch, setHistorySearch] = useState("");

  const role = currentUser?.primaryRole ?? currentUser?.role ?? null;
  const isManager = isManagerRole(role);

  const loadItems = async () => {
    setLoading(true);
    try {
      const data = await apiFetch<ValidationResponse>("/laboratory/validations");
      setItems(data.items || []);
      setSelectedValidationId("");
      setSelectedItem(null);
    } catch (error) {
      console.error("Impossible de charger les validations laboratoire", error);
      setItems([]);
      setSelectedItem(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadItems();
    const refresh = () => loadItems();
    socket?.on("lab.result.created", refresh);
    socket?.on("lab.critical-alert.acknowledged", refresh);
    return () => {
      socket?.off("lab.result.created", refresh);
      socket?.off("lab.critical-alert.acknowledged", refresh);
    };
  }, [socket]);

  const pendingItems = useMemo(() => items.filter(
    (item) => item.resultStatus === "PENDING" || item.resultStatus === "TECHNICAL_VALIDATED" || item.status === "TECHNICAL_VALIDATION"
  ), [items]);
  const validatedItems = useMemo(() => items.filter((item) => ["BIOLOGICALLY_VALIDATED", "VERIFIED", "AVAILABLE"].includes(item.resultStatus || "")), [items]);
  const rejectedItems = useMemo(() => items.filter((item) => ["REJECTED", "CORRECTION_REQUESTED"].includes(item.resultStatus || "")), [items]);

  const filteredPendingItems = useMemo(() => {
    const query = pendingSearch.trim().toLowerCase();
    if (!query) return pendingItems;

    return pendingItems.filter((item) => {
      const haystack = [
        item.requestId,
        item.patientName,
        item.testName,
        item.technicianName || "",
        item.status,
        formatDate(item.submittedAt),
        item.priority || "NORMAL",
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(query);
    });
  }, [pendingItems, pendingSearch]);

  const filteredHistoryValidations = useMemo(() => {
    const query = historySearch.trim().toLowerCase();
    if (!query) return selectedItem?.validations || [];

    return (selectedItem?.validations || []).filter((validation) => {
      const haystack = [
        selectedItem?.patientName || "",
        selectedItem?.testName || "",
        validation.decision,
        validation.validatorName || "",
        formatDate(validation.decisionDate),
        validation.version || 1,
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(query);
    });
  }, [historySearch, selectedItem]);

  const submitDecision = async () => {
    if (!selectedValidationId || !selectedItem) {
      setMessage("Veuillez d'abord sélectionner un examen à traiter.");
      return;
    }
    if (!isManager) {
      setMessage("Seuls les responsables laboratoire peuvent modifier une validation biologique.");
      return;
    }
    if (decision === "REJECT" && !reason.trim()) {
      setMessage("Le motif du refus est obligatoire.");
      return;
    }
    if ((decision === "CORRECTION" || decision === "REJECT") && !observations.trim()) {
      setMessage("Les observations sont obligatoires pour cette décision.");
      return;
    }

    setSubmitting(true);
    setMessage(null);
    try {
      await apiFetch(`/laboratory/validations/${selectedItem.id}/decision`, {
        method: "POST",
        body: JSON.stringify({
          decision,
          reason: reason || undefined,
          observations: observations || undefined,
          instructions: instructions || undefined,
          priority,
        }),
      });
      setMessage("Décision enregistrée avec succès.");
      setReason("");
      setObservations("");
      setInstructions("");
      await loadItems();
    } catch (error) {
      console.error("Impossible d'enregistrer la décision", error);
      setMessage("Impossible d'enregistrer la décision. Veuillez réessayer.");
    } finally {
      setSubmitting(false);
    }
  };

  const printLabResult = async () => {
    if (!selectedItem) return;
    const clinic = await getClinicDocumentBranding();
    const clinicContact = documentIdentityLine(clinic);
    const clinicLegal = documentLegalLine(clinic);
    const rows = (selectedItem.parameters || []).map((parameter) => `
      <tr>
        <td>${escapeHtml(parameter.name)}</td>
        <td>${escapeHtml(parameter.value || "-")}</td>
        <td>${escapeHtml(parameter.unit || "-")}</td>
        <td>${escapeHtml(parameter.referenceRange || "-")}</td>
        <td>${escapeHtml(parameter.interpretation || (parameter.outOfRange ? "Hors limites" : "Dans les limites"))}</td>
      </tr>
    `).join("");
    const html = `<!doctype html>
      <html>
        <head>
          <meta charset="utf-8" />
          <title>Resultat laboratoire - ${escapeHtml(selectedItem.patientName)}</title>
          <style>
            @page { size: A4; margin: 16mm; }
            body { ${BRAND_PRINT_FONT_CSS}; color: #111827; margin: 0; }
            .header { display: flex; justify-content: space-between; gap: 24px; border-bottom: 2px solid #991b1b; padding-bottom: 14px; }
            .brand { display: flex; gap: 12px; align-items: center; }
            .logo { width: 58px; height: 58px; object-fit: contain; }
            .clinic { font-size: 20px; font-weight: 800; color: #0D9488; letter-spacing: .04em; }
            .meta { text-align: right; font-size: 11px; color: #4b5563; line-height: 1.6; }
            h1 { margin: 22px 0 8px; text-align: center; font-size: 18px; text-transform: uppercase; }
            .grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px 18px; margin: 18px 0; font-size: 12px; }
            .label { color: #6b7280; font-size: 10px; text-transform: uppercase; }
            .value { font-weight: 700; margin-top: 2px; }
            table { width: 100%; border-collapse: collapse; margin-top: 14px; font-size: 11px; }
            th { background: #f3f4f6; color: #111827; text-align: left; text-transform: uppercase; font-size: 10px; }
            th, td { border: 1px solid #d1d5db; padding: 9px; vertical-align: top; }
            .footer { margin-top: 32px; display: grid; grid-template-columns: 1fr 220px; gap: 24px; align-items: end; }
            .note { font-size: 10px; color: #6b7280; border-top: 1px solid #d1d5db; padding-top: 10px; }
            .signature { border-top: 1px solid #111827; padding-top: 8px; text-align: center; font-size: 11px; min-height: 72px; }
            .service { text-align: right; font-weight: 800; color: #991b1b; margin-bottom: 48px; }
          </style>
        </head>
        <body>
          <div class="header">
            <div class="brand">
              <img class="logo" src="${documentLogoUrl(clinic)}" />
              <div>
                <div class="clinic">${escapeHtml(clinic.name)}</div>
                <div style="font-size:11px;color:#4b5563;">Laboratoire d'analyses medicales</div>
                ${clinicContact ? `<div style="font-size:10px;color:#4b5563;">${escapeHtml(clinicContact)}</div>` : ""}
              </div>
            </div>
            <div class="meta">
              <div>Demande: ${escapeHtml(selectedItem.requestId)}</div>
              <div>Date reception: ${escapeHtml(formatDate(selectedItem.prescriptionDate || selectedItem.submittedAt))}</div>
              <div>Date validation: ${escapeHtml(formatDate(selectedItem.decision?.decisionDate || selectedItem.technicalValidationAt))}</div>
            </div>
          </div>
          <h1>Bon de resultat laboratoire</h1>
          <div class="grid">
            <div><div class="label">Patient</div><div class="value">${escapeHtml(selectedItem.patientName)}</div></div>
            <div><div class="label">Age / Sexe</div><div class="value">${selectedItem.patientAge ?? "-"} ans / ${escapeHtml(selectedItem.patientGender || "-")}</div></div>
            <div><div class="label">Examen</div><div class="value">${escapeHtml(selectedItem.testName)}</div></div>
            <div><div class="label">Prescripteur</div><div class="value">${escapeHtml(selectedItem.prescriberName || "-")}</div></div>
            <div><div class="label">Technicien</div><div class="value">${escapeHtml(selectedItem.technicianName || "-")}</div></div>
            <div><div class="label">Validateur</div><div class="value">${escapeHtml(selectedItem.decision?.validatorName || selectedItem.validations?.[0]?.validatorName || "-")}</div></div>
          </div>
          <table>
            <thead><tr><th>Parametre</th><th>Resultat</th><th>Unite</th><th>Valeurs de reference</th><th>Interpretation</th></tr></thead>
            <tbody>${rows || '<tr><td colspan="5">Aucun parametre detaille.</td></tr>'}</tbody>
          </table>
          <div class="footer">
            <div class="note">Document généré par Aulia Care. Les résultats doivent être interprétés par le médecin demandeur selon le contexte clinique du patient.</div>
            <div>
              <div class="service">Service Laboratoire</div>
              <div class="signature">Signature / Sceau du responsable</div>
            </div>
          </div>
          <div class="note">${escapeHtml(clinic.documentFooter || clinicLegal || "Document officiel généré par Aulia Care")}</div>
        </body>
      </html>`;
    const win = window.open("", "_blank");
    if (!win) return;
    win.document.write(html);
    win.document.close();
    win.focus();
    setTimeout(() => win.print(), 300);
  };

  return (
    <AdminPageShell
      title={isManager ? tx("Validations laboratoire") : tx("Suivi de mes analyses")}
      subtitle={isManager ? tx("Validation biologique, refus et correction des résultats laboratoire.") : tx("Consultation des statuts de vos analyses et des décisions du responsable.")}
      actions={
        <div className="flex flex-wrap gap-2">
          <button onClick={printLabResult} disabled={!selectedItem} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 disabled:opacity-50 dark:border-slate-800 dark:bg-white/[0.03] dark:text-slate-200">
            <Printer size={16} /> {tx("Imprimer resultat")}
          </button>
          <button onClick={loadItems} className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white">
            <RefreshCw size={16} /> {tx("Actualiser")}
          </button>
        </div>
      }
    >
      <PageMeta title={tx("Validations laboratoire | Aulia Care")} description={tx("Workflow complet de validation biologique et suivi des analyses.")} />
      <PageBreadcrumb pageTitle={isManager ? tx("Validations laboratoire") : tx("Suivi de mes analyses")} />

      <div className="grid gap-4 md:grid-cols-4">
        <StatCard icon={<ClipboardList size={18} />} label={tx("En attente")} value={pendingItems.length} tone="amber" />
        <StatCard icon={<CheckCircle2 size={18} />} label={tx("Validés")} value={validatedItems.length} tone="green" />
        <StatCard icon={<AlertTriangle size={18} />} label={tx("Refus / correction")} value={rejectedItems.length} tone="red" />
        <StatCard icon={<ShieldCheck size={18} />} label={tx("Mon rôle")} value={isManager ? "Responsable" : "Technicien"} tone="blue" />
      </div>

      {message ? (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800 dark:border-emerald-900/40 dark:bg-emerald-950/20 dark:text-emerald-300">
          {txn(message)}
        </div>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-[1.2fr_0.8fr]">
        <div className="space-y-6">
          <Panel title={isManager ? tx("En attente de validation biologique") : tx("Mes analyses")} subtitle={tx("Données chargées depuis le workflow laboratoire existant.")}>
            <label className="mb-3 block text-sm">
              <span className="mb-2 block font-medium text-slate-700 dark:text-slate-300">{tx("Rechercher")}</span>
              <input
                value={pendingSearch}
                onChange={(event) => setPendingSearch(event.target.value)}
                placeholder={tx("Demande, Patient, Examen, Technicien, Statut, Date, Priorité")}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </label>
            <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
              <DataTable
                headers={["Demande", "Patient", "Examen", "Technicien", "Statut", "Date saisie", "Priorité"]}
                rows={filteredPendingItems.map((item) => [
                  item.requestId,
                  item.patientName,
                  item.testName,
                  item.technicianName || "-",
                  item.status,
                  formatDate(item.submittedAt),
                  item.priority || "NORMAL",
                ])}
              />
            </div>
          </Panel>

          <Panel title={tx("Historique des validations")} subtitle={tx("Toutes les décisions successives conservées dans la traçabilité laboratoire.")}>
            <label className="mb-3 block text-sm">
              <span className="mb-2 block font-medium text-slate-700 dark:text-slate-300">{tx("Rechercher")}</span>
              <input
                value={historySearch}
                onChange={(event) => setHistorySearch(event.target.value)}
                placeholder={tx("Patient, Examen, Décision, Responsable, Date, Version")}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </label>
            <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
              <DataTable
                headers={["Patient", "Examen", "Décision", "Responsable", "Date", "Version"]}
                rows={filteredHistoryValidations.map((validation) => [
                  selectedItem?.patientName || "-",
                  selectedItem?.testName || "-",
                  validation.decision,
                  validation.validatorName || "-",
                  formatDate(validation.decisionDate),
                  validation.version || 1,
                ])}
              />
            </div>
          </Panel>
        </div>

        <aside className="space-y-6">
          <Panel title={tx("Détail de l'analyse")} subtitle={tx("Informations patient, demande et résultats extraites de la base.")}>
            {loading ? (
              <p className="text-sm text-slate-500">{tx("Chargement...")}</p>
            ) : !selectedItem ? (
              <p className="text-sm text-slate-500">{tx("Aucune analyse sélectionnée.")}</p>
            ) : (
              <div className="space-y-4">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950">
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">{txn(selectedItem.patientName)}</p>
                  <p className="mt-1 text-xs text-slate-500">{txn(selectedItem.patientAge) ?? "-"} {tx("ans •")} {txn(selectedItem.patientGender) || "-"}</p>
                  <p className="mt-2 text-sm text-slate-700 dark:text-slate-300">{tx("Examen:")} {txn(selectedItem.testName)}</p>
                  <p className="mt-1 text-sm text-slate-700 dark:text-slate-300">{tx("Prescripteur:")} {txn(selectedItem.prescriberName) || "-"}</p>
                  <p className="mt-1 text-sm text-slate-700 dark:text-slate-300">{tx("Service:")} {txn(selectedItem.serviceName) || "-"}</p>
                </div>

                <div className="space-y-2">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{tx("Paramètres")}</h3>
                  {(selectedItem.parameters || []).length === 0 ? (
                    <p className="text-sm text-slate-500">{tx("Aucun paramètre enregistré.")}</p>
                  ) : (
                    selectedItem.parameters?.map((parameter) => (
                      <div key={parameter.id} className="rounded-lg border border-slate-200 p-3 text-sm dark:border-slate-800">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-slate-900 dark:text-white">{txn(parameter.name)}</span>
                          {parameter.outOfRange ? <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-700">{tx("Hors limites")}</span> : null}
                        </div>
                        <p className="mt-1 text-slate-600 dark:text-slate-300">{tx("Valeur:")} {txn(parameter.value) ?? "-"} {txn(parameter.unit) || ""}</p>
                        <p className="text-xs text-slate-500">{tx("Référence:")} {txn(parameter.referenceRange) || "-"}</p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </Panel>

          {isManager ? (
            <Panel title={tx("Décision du responsable")} subtitle={tx("Validation biologique, refus ou correction.")}>
              <div className="space-y-3">
                <label className="block text-sm">
                  <span className="mb-2 block text-slate-700 dark:text-slate-300">{tx("Examen à traiter")}</span>
                  <select
                    value={selectedValidationId}
                    onChange={(event) => {
                      const nextId = event.target.value;
                      setSelectedValidationId(nextId);
                      setSelectedItem(items.find((item) => item.id === nextId) || null);
                    }}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="">{tx("Sélectionner un examen")}</option>
                    {pendingItems.map((item) => (
                      <option key={item.id} value={item.id}>
                        {txn(item.patientName)} — {txn(item.testName)}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block text-sm">
                  <span className="mb-2 block text-slate-700 dark:text-slate-300">{tx("Action")}</span>
                  <select value={decision} onChange={(event) => setDecision(event.target.value as ValidationDecision)} disabled={!selectedValidationId} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950">
                    <option value="VALIDATE">{tx("Valider")}</option>
                    <option value="REJECT">{tx("Refuser")}</option>
                    <option value="CORRECTION">{tx("Demander une correction")}</option>
                  </select>
                </label>

                {decision === "REJECT" ? (
                  <label className="block text-sm">
                    <span className="mb-2 block text-slate-700 dark:text-slate-300">{tx("Motif du refus")}</span>
                    <input value={reason} onChange={(event) => setReason(event.target.value)} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950" />
                  </label>
                ) : null}

                <label className="block text-sm">
                  <span className="mb-2 block text-slate-700 dark:text-slate-300">{tx("Observations")}</span>
                  <textarea value={observations} onChange={(event) => setObservations(event.target.value)} rows={3} disabled={!selectedValidationId} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950" />
                </label>

                {decision === "CORRECTION" ? (
                  <>
                    <label className="block text-sm">
                      <span className="mb-2 block text-slate-700 dark:text-slate-300">{tx("Instructions de correction")}</span>
                      <textarea value={instructions} onChange={(event) => setInstructions(event.target.value)} rows={3} disabled={!selectedValidationId} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950" />
                    </label>
                    <label className="block text-sm">
                      <span className="mb-2 block text-slate-700 dark:text-slate-300">{tx("Priorité")}</span>
                      <select value={priority} onChange={(event) => setPriority(event.target.value)} disabled={!selectedValidationId} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950">
                        <option value="HIGH">{tx("Haute")}</option>
                        <option value="MEDIUM">{tx("Moyenne")}</option>
                        <option value="LOW">{tx("Faible")}</option>
                      </select>
                    </label>
                  </>
                ) : null}

                <button onClick={submitDecision} disabled={submitting || !selectedValidationId || !selectedItem} className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">
                  {submitting ? tx("Enregistrement...") : tx("Enregistrer la décision")}
                </button>
              </div>
            </Panel>
          ) : (
            <Panel title={tx("Retour technicien")} subtitle={tx("Statut des analyses assignées et dernières décisions du responsable.")}>
              <div className="space-y-3">
                {items.filter((item) => item.technicianName).length === 0 ? (
                  <p className="text-sm text-slate-500">{tx("Aucune analyse assignée.")}</p>
                ) : items.map((item) => (
                  <div key={item.id} className="rounded-lg border border-slate-200 p-3 text-sm dark:border-slate-800">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-semibold text-slate-900 dark:text-white">{txn(item.testName)}</p>
                      <span className="rounded-full bg-slate-100 px-2 py-1 text-xs font-semibold uppercase text-slate-700 dark:bg-slate-900 dark:text-slate-200">{txn(item.status)}</span>
                    </div>
                    <p className="mt-1 text-slate-600 dark:text-slate-300">{tx("Patient:")} {txn(item.patientName)}</p>
                    <p className="mt-1 text-xs text-slate-500">{tx("Responsable:")} {txn(item.validations?.[0]?.validatorName) || "-"}</p>
                    {item.decision ? (
                      <div className="mt-2 rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-950">
                        <p><strong>{tx("Décision:")}</strong> {txn(item.decision.decision)}</p>
                        <p><strong>{tx("Observations:")}</strong> {txn(item.decision.observations) || "-"}</p>
                        <p><strong>{tx("Instructions:")}</strong> {txn(item.decision.instructions) || "-"}</p>
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            </Panel>
          )}
        </aside>
      </div>
    </AdminPageShell>
  );
}

function escapeHtml(value: string) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}
