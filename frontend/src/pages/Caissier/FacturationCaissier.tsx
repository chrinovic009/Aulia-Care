import React, { useEffect, useState, useMemo } from "react";
import { createPayment, fetchAllInvoices } from "../../api/cashier";
import { showActionFeedback } from "../../components/common/ActionFeedbackProvider";
import { Modal } from "../../components/ui/modal";
import { InvoicePrintTemplate } from "./InvoicePrintTemplate";
import { fetchFiscalInvoice, type FiscalInvoice } from "../../api/hospitalFlows";
import { formatInvoiceId } from "../../utils/formatId";
import { getClinicDocumentBranding, type ClinicDocumentBranding } from "../../utils/clinicDocumentBranding";
import { appLocale, tx, txn } from "../../i18n";

interface InvoiceDetail {
  id: string;
  patientId: string;
  patientName: string;
  patientPhone?: string;
  patientEmail?: string;
  patientCompany?: string | null;
  patientWorkflowStatus?: string | null;
  invoiceNumber?: string;
  type: string;
  status: string;
  totalAmount: number;
  balanceDue: number;
  issuedAt: string;
  dueDate: string;
  remarks?: string;
  payments?: Array<{
    id: string;
    amount: number;
    method: string;
    paidAt: string;
    reference?: string;
  }>;
  invoiceLines?: Array<{
    id: string;
    label: string;
    quantity: number;
    unitPrice: number;
    totalAmount: number;
  }>;
  createdAt: string;
}

interface VisitSummary {
  patientId: string;
  patientName: string;
  patientPhone?: string;
  patientEmail?: string;
  patientWorkflowStatus?: string | null;
  invoices: InvoiceDetail[];
  totalAmount: number;
  paidAmount: number;
  balanceDue: number;
  status: string;
}

const normalizeInvoiceText = (value?: string | null) =>
  (value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();

const buildFrenchVisitDescription = (invoice: InvoiceDetail) => {
  const lines = (invoice.invoiceLines || []).map((line) => line.label).filter(Boolean);
  if (lines.length > 0) {
    return lines
      .map((line) => {
        const label = normalizeInvoiceText(line);
        const lower = label.toLowerCase();

        if (lower.includes("laboratoire") || lower.includes("examen laboratoire") || lower.includes("analyse")) {
          const detail = label.replace(/^.*?(laboratoire|examen laboratoire|analyse)[\s:-]*/i, "").trim();
          if (!detail) {
            return "Laboratoire||Examen de laboratoire";
          }
          if (lower.includes("hematologie") || lower.includes("hématologie")) {
            return "Laboratoire||Examen d'hématologie";
          }
          if (lower.includes("glucose")) {
            return `Laboratoire||${detail}`;
          }
          return `Laboratoire||${detail}`;
        }

        if (lower.includes("quinine")) {
          return "Pharmacie||Quinine 300 mg";
        }
        if (lower.includes("amoxicilline") || lower.includes("antibiotique") || lower.includes("medicament") || lower.includes("pharmacie")) {
          return `Pharmacie||${label}`;
        }

        if (lower.includes("consultation") || lower.includes("medecin")) {
          return "Consultation||Consultation médicale";
        }

        if (lower.includes("imagerie") || lower.includes("radiologie") || lower.includes("radio")) {
          return "Imagerie||Examen d'imagerie";
        }

        if (lower.includes("admission") || lower.includes("hospitalisation")) {
          return "Admission||Frais d'admission";
        }

        return `Service médical||${label}`;
      })
      .join("||");
  }

  const normalizedType = normalizeInvoiceText(invoice.type).toLowerCase();
  const normalizedRemarks = normalizeInvoiceText(invoice.remarks).toLowerCase();

  if (normalizedType.includes("laboratoire") || normalizedRemarks.includes("laboratoire") || normalizedType.includes("lab")) {
    if (normalizedRemarks.includes("hematologie")) {
      return "Laboratoire||Examen d'hématologie";
    }
    if (normalizedRemarks.includes("biochimie") || normalizedRemarks.includes("chimie")) {
      return "Laboratoire||Analyse biochimique";
    }
    return "Laboratoire||Examen de laboratoire";
  }

  if (normalizedType.includes("pharm") || normalizedRemarks.includes("pharmacie") || normalizedRemarks.includes("medicament")) {
    if (normalizedRemarks.includes("quinine")) {
      return "Pharmacie||Quinine 300 mg";
    }
    return "Pharmacie||Médicament";
  }

  return "Service médical||Prestation clinique";
};

const FacturationCaissier: React.FC = () => {
  const [invoices, setInvoices] = useState<InvoiceDetail[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [filterStatus, setFilterStatus] = useState<"ALL" | "PENDING" | "PAID" | "PARTIALLY_PAID">("ALL");
  const [printingInvoice, setPrintingInvoice] = useState<InvoiceDetail | null>(null);
  const [printingInvoicePosition, setPrintingInvoicePosition] = useState<number | undefined>(undefined);
  const [printingVisit, setPrintingVisit] = useState<VisitSummary | null>(null);
  const [printBranding, setPrintBranding] = useState<ClinicDocumentBranding | null>(null);
  const [printFiscal, setPrintFiscal] = useState<FiscalInvoice | null>(null);
  const [previewActive, setPreviewActive] = useState(false);
  const [settlementInvoice, setSettlementInvoice] = useState<InvoiceDetail | null>(null);
  const [settlementIsFull, setSettlementIsFull] = useState(true);
  const [settlementAmount, setSettlementAmount] = useState("");
  const [settlementSaving, setSettlementSaving] = useState(false);

  const canSettleSubscriptionInvoice = (invoice: InvoiceDetail) => {
    if (invoice.type !== "SUBSCRIPTION_MONTHLY" || Number(invoice.balanceDue) <= 0 || !invoice.dueDate) return false;
    const windowStartsAt = new Date(invoice.dueDate);
    windowStartsAt.setDate(windowStartsAt.getDate() - 2);
    return new Date() >= windowStartsAt;
  };

  const openSettlement = (invoice: InvoiceDetail) => {
    setSettlementInvoice(invoice);
    setSettlementIsFull(true);
    setSettlementAmount(String(Number(invoice.balanceDue)));
  };

  const settleSubscriptionInvoice = async () => {
    if (!settlementInvoice) return;
    const amount = settlementIsFull ? Number(settlementInvoice.balanceDue) : Number(settlementAmount);
    if (!Number.isFinite(amount) || amount <= 0 || amount > Number(settlementInvoice.balanceDue)) {
      showActionFeedback({ kind: "warning", title: "Montant invalide", message: "Saisissez un montant supérieur à zéro et inférieur ou égal au solde dû." });
      return;
    }
    try {
      setSettlementSaving(true);
      await createPayment({
        invoiceId: settlementInvoice.id,
        amount,
        method: "BANK_TRANSFER",
        reference: `REG-ENT-${settlementInvoice.id.slice(0, 8)}-${Date.now()}`,
      });
      setSettlementInvoice(null);
      await load();
      showActionFeedback({
        kind: "success",
        title: settlementIsFull ? "Facture entreprise réglée" : "Paiement partiel enregistré",
        message: settlementIsFull ? "Le règlement total a été tracé." : "Le montant versé a été déduit. Le solde reste exigible.",
      });
    } catch (error) {
      showActionFeedback({ kind: "error", title: "Paiement non enregistré", message: error instanceof Error ? error.message : "Le serveur a refusé ce règlement." });
    } finally {
      setSettlementSaving(false);
    }
  };

  const load = async () => {
    try {
      setLoading(true);
      setError(null);
      const data = await fetchAllInvoices();
      setInvoices(data);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Erreur lors du chargement des factures";
      setError(message);
      console.error("Error loading factures:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    const interval = setInterval(load, 30000); // Refresh every 30 seconds
    return () => clearInterval(interval);
  }, []);

  const filtered = useMemo(() => {
    let results = invoices;

    // Filter by status
    if (filterStatus !== "ALL") {
      results = results.filter((inv) => inv.status === filterStatus);
    }

    // Filter by search query
    if (query) {
      const q = query.toLowerCase();
      results = results.filter(
        (inv) =>
          (inv.invoiceNumber || "").toLowerCase().includes(q) ||
          (inv.patientName || "").toLowerCase().includes(q) ||
          (inv.patientPhone || "").toLowerCase().includes(q) ||
          (inv.patientId || "").toLowerCase().includes(q)
      );
    }

    // Sort by issued date (most recent first)
    return results.sort((a, b) => new Date(b.issuedAt).getTime() - new Date(a.issuedAt).getTime());
  }, [invoices, query, filterStatus]);

  const totals = useMemo(() => {
    const pending = invoices.filter((i) => i.status === "PENDING");
    const paid = invoices.filter((i) => i.status === "PAID");
    const partial = invoices.filter((i) => i.status === "PARTIALLY_PAID");
    const totalAmount = invoices.reduce((sum, i) => sum + Number(i.totalAmount || 0), 0);
    const totalDue = invoices.reduce((sum, i) => sum + Number(i.balanceDue || 0), 0);

    return {
      pendingCount: pending.length,
      paidCount: paid.length,
      partialCount: partial.length,
      totalAmount,
      totalDue,
    };
  }, [invoices]);

  const visitSummaries = useMemo<VisitSummary[]>(() => {
    const grouped = new Map<string, VisitSummary>();

    invoices.forEach((invoice) => {
      const existing = grouped.get(invoice.patientId);
      const paidAmount = (invoice.payments || []).reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
      const balanceDue = Math.max(Number(invoice.totalAmount || 0) - paidAmount, 0);
      const status = balanceDue <= 0 ? "PAID" : paidAmount > 0 ? "PARTIALLY_PAID" : "PENDING";

      if (existing) {
        existing.invoices.push(invoice);
        existing.totalAmount += Number(invoice.totalAmount || 0);
        existing.paidAmount += paidAmount;
        existing.balanceDue += balanceDue;
        existing.status = existing.balanceDue > 0 ? (existing.paidAmount > 0 ? "PARTIALLY_PAID" : "PENDING") : "PAID";
      } else {
        grouped.set(invoice.patientId, {
          patientId: invoice.patientId,
          patientName: invoice.patientName,
          patientPhone: invoice.patientPhone,
          patientEmail: invoice.patientEmail,
          patientWorkflowStatus: invoice.patientWorkflowStatus,
          invoices: [invoice],
          totalAmount: Number(invoice.totalAmount || 0),
          paidAmount,
          balanceDue,
          status,
        });
      }
    });

    return Array.from(grouped.values()).sort((a, b) => b.totalAmount - a.totalAmount);
  }, [invoices]);

  const handlePrintInvoice = async (invoice: InvoiceDetail) => {
    const [branding, fiscal] = await Promise.all([getClinicDocumentBranding(), fetchFiscalInvoice(invoice.id).catch(() => null)]);
    setPrintBranding(branding);
    setPrintFiscal(fiscal);
    const index = filtered.findIndex((item) => item.id === invoice.id);
    setPrintingInvoicePosition(index >= 0 ? index + 1 : undefined);
    setPrintingInvoice(invoice);
    setPrintingVisit(null);
    // wait until the print area is rendered to avoid blank printouts
    const waitAndPrint = async () => {
      const start = Date.now();
      const timeout = 3000;
      // show print area in screen mode while we prepare print
      try {
        document.body.classList.add("print-preview");
      } catch {}
      while (Date.now() - start < timeout) {
        const el = document.getElementById("invoice-print-area");
        if (el && el.children && el.children.length > 0) {
          // small delay to ensure styles applied
          await new Promise((r) => setTimeout(r, 80));
          const cleanup = () => {
            setPrintingInvoice(null);
            setPrintingInvoicePosition(undefined);
            document.body.classList.remove("print-preview");
          };
          window.addEventListener("afterprint", cleanup, { once: true });
          window.print();
          window.setTimeout(cleanup, 1500);
          return;
        }
        // poll
        // eslint-disable-next-line no-await-in-loop
        await new Promise((r) => setTimeout(r, 50));
      }
      // fallback: still try to print
      const cleanup = () => {
        setPrintingInvoice(null);
        setPrintingInvoicePosition(undefined);
        document.body.classList.remove("print-preview");
      };
      window.addEventListener("afterprint", cleanup, { once: true });
      window.print();
      window.setTimeout(cleanup, 1500);
    };
    void waitAndPrint();
  };

  const handlePrintVisit = async (visit: VisitSummary) => {
    const branding = await getClinicDocumentBranding();
    setPrintBranding(branding);
    setPrintingVisit(visit);
    setPrintingInvoice(null);
    setPrintingInvoicePosition(undefined);
    const waitAndPrintVisit = async () => {
      const start = Date.now();
      const timeout = 3000;
      try {
        document.body.classList.add("print-preview");
      } catch {}
      while (Date.now() - start < timeout) {
        const el = document.getElementById("invoice-print-area");
        if (el && el.children && el.children.length > 0) {
          await new Promise((r) => setTimeout(r, 80));
          const cleanup = () => { setPrintingVisit(null); document.body.classList.remove("print-preview"); };
          window.addEventListener("afterprint", cleanup, { once: true });
          window.print();
          window.setTimeout(cleanup, 1500);
          return;
        }
        await new Promise((r) => setTimeout(r, 50));
      }
      const cleanup = () => { setPrintingVisit(null); document.body.classList.remove("print-preview"); };
      window.addEventListener("afterprint", cleanup, { once: true });
      window.print();
      window.setTimeout(cleanup, 1500);
    };
    void waitAndPrintVisit();
  };

  if (loading) {
    return (
      <div className="p-4 sm:p-6 flex items-center justify-center h-screen">
        <div className="text-lg text-gray-600">{tx("Chargement des factures...")}</div>
      </div>
    );
  }

  const getStatusBadge = (status: string) => {
    const baseClass = "px-2 py-1 text-xs font-medium rounded";
    switch (status) {
      case "PAID":
        return `${baseClass} bg-green-100 text-green-800`;
      case "PENDING":
        return `${baseClass} bg-red-100 text-red-800`;
      case "PARTIALLY_PAID":
        return `${baseClass} bg-yellow-100 text-yellow-800`;
      default:
        return `${baseClass} bg-gray-100 text-gray-800`;
    }
  };

  const getStatusLabel = (status: string) => {
    switch (status) {
      case "PAID":
        return "Payée";
      case "PENDING":
        return "En attente";
      case "PARTIALLY_PAID":
        return "Partiellement payée";
      default:
        return status;
    }
  };

  return (
    <>
    <style>
      {`
        @media screen {
          #invoice-print-area { display: none; }
          body.print-preview #main-content { display: none !important; }
          body.print-preview #invoice-print-area { display: block !important; }
        }
        @media print {
          body { margin: 0; padding: 0; background: #fff; }
          #main-content { display: none !important; }
          #invoice-print-area { display: block !important; }
        }
      `}
    </style>
    <div id="main-content">
      <div className="p-4 sm:p-6">
        <h1 className="text-2xl font-semibold mb-4">{tx("Facturation")}</h1>

      {error && (
        <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded text-sm text-red-700">
          {txn(error)}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-5 gap-3 mb-4">
        <div className="p-3 bg-white rounded shadow text-center">
          <div className="text-sm text-gray-500">{tx("Montant total")}</div>
          <div className="text-xl font-bold">{txn(totals.totalAmount.toLocaleString(undefined, { minimumFractionDigits: 0 }))} {tx("CDF")}</div>
        </div>
        <div className="p-3 bg-white rounded shadow text-center">
          <div className="text-sm text-gray-500">{tx("Soldes à recouvrer")}</div>
          <div className="text-xl font-bold text-red-600">{txn(totals.totalDue.toLocaleString(undefined, { minimumFractionDigits: 0 }))} {tx("CDF")}</div>
        </div>
        <div className="p-3 bg-white rounded shadow text-center">
          <div className="text-sm text-gray-500">{tx("En attente")}</div>
          <div className="text-xl font-bold text-orange-600">{txn(totals.pendingCount)}</div>
        </div>
        <div className="p-3 bg-white rounded shadow text-center">
          <div className="text-sm text-gray-500">{tx("Payées")}</div>
          <div className="text-xl font-bold text-green-600">{txn(totals.paidCount)}</div>
        </div>
        <div className="p-3 bg-white rounded shadow text-center">
          <div className="text-sm text-gray-500">{tx("Partiellement payées")}</div>
          <div className="text-xl font-bold text-yellow-600">{txn(totals.partialCount)}</div>
        </div>
      </div>

      <div className="mb-4 space-y-3">
        <div>
          <input
            placeholder={tx("Rechercher facture, patient, dossier, téléphone...")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="w-full px-3 py-2 border rounded"
          />
        </div>
        <div className="flex gap-2 flex-wrap">
          <button
            onClick={() => setFilterStatus("ALL")}
            className={`px-4 py-2 rounded text-sm ${filterStatus === "ALL" ? "bg-slate-900 text-white" : "bg-white border"}`}
          >
            {tx("Toutes (")}{invoices.length})
          </button>
          <button
            onClick={() => setFilterStatus("PENDING")}
            className={`px-4 py-2 rounded text-sm ${filterStatus === "PENDING" ? "bg-orange-600 text-white" : "bg-white border"}`}
          >
            {tx("En attente (")}{txn(totals.pendingCount)})
          </button>
          <button
            onClick={() => setFilterStatus("PAID")}
            className={`px-4 py-2 rounded text-sm ${filterStatus === "PAID" ? "bg-green-600 text-white" : "bg-white border"}`}
          >
            {tx("Payées (")}{txn(totals.paidCount)})
          </button>
          <button
            onClick={() => setFilterStatus("PARTIALLY_PAID")}
            className={`px-4 py-2 rounded text-sm ${filterStatus === "PARTIALLY_PAID" ? "bg-yellow-600 text-white" : "bg-white border"}`}
          >
            {tx("Partiellement payées (")}{txn(totals.partialCount)})
          </button>
        </div>
      </div>

      <div className="overflow-x-auto overscroll-x-contain rounded bg-white shadow">
        <table className="w-full text-sm">
          <thead className="bg-gray-50">
            <tr>
              <th className="p-3 text-left">{tx("Facture #")}</th>
              <th className="p-3 text-left">{tx("Patient")}</th>
              <th className="p-3 text-left">{tx("Téléphone")}</th>
              <th className="p-3 text-right">{tx("Montant")}</th>
              <th className="p-3 text-right">{tx("Solde dû")}</th>
              <th className="p-3 text-left">{tx("Statut")}</th>
              <th className="p-3 text-left">{tx("Date d'émission")}</th>
              <th className="p-3 text-center">{tx("Actions")}</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={8} className="p-4 text-sm text-gray-600 text-center">
                  {tx("Aucune facture trouvée.")}
                </td>
              </tr>
            ) : (
              filtered.map((inv, idx) => {
                const [firstName, ...restNames] = (inv.patientName || "").trim().split(/\s+/);
                const patient = { firstName, lastName: restNames[restNames.length - 1] || "" };
                return (
                <tr key={inv.id} className="border-t hover:bg-gray-50">
                  <td className="p-3 font-medium text-blue-600">{txn(formatInvoiceId(idx + 1, patient))}</td>
                  <td className="p-3"><div>{txn(inv.patientName)}</div>{inv.type === "SUBSCRIPTION_MONTHLY" && inv.patientCompany ? <div className="mt-1 text-xs font-medium text-aulia-teal">{tx("Abonné ·")} {txn(inv.patientCompany)}</div> : null}</td>
                  <td className="p-3 text-sm">{txn(inv.patientPhone) || "—"}</td>
                  <td className="p-3 text-right font-medium">
                    {txn(inv.totalAmount.toLocaleString(undefined, { minimumFractionDigits: 0 }))} {tx("CDF")}
                  </td>
                  <td className={`p-3 text-right font-medium ${inv.balanceDue > 0 ? "text-red-600" : "text-green-600"}`}>
                    {txn(inv.balanceDue.toLocaleString(undefined, { minimumFractionDigits: 0 }))} {tx("CDF")}
                  </td>
                  <td className="p-3">
                    <span className={getStatusBadge(inv.status)}>{txn(getStatusLabel(inv.status))}</span>
                  </td>
                  <td className="p-3 text-sm">{txn(new Date(inv.issuedAt).toLocaleDateString(appLocale()))}</td>
                  <td className="p-3 text-center">
                  <div className="flex items-center justify-center gap-2">
                    <button
                      onClick={() => handlePrintInvoice(inv)}
                      className="px-3 py-1 bg-slate-900 text-white rounded text-xs hover:bg-slate-800"
                    >
                      {tx("Imprimer facture")}
                    </button>
                    <button
                      onClick={() => {
                        setPrintingInvoice(inv);
                        setPrintingVisit(null);
                        try { document.body.classList.add('print-preview'); } catch {}
                        setPreviewActive(true);
                      }}
                      className="px-3 py-1 bg-blue-600 text-white rounded text-xs hover:bg-blue-700"
                    >
                      {tx("Prévisualiser")}
                    </button>
                    {inv.type === "SUBSCRIPTION_MONTHLY" && (
                      canSettleSubscriptionInvoice(inv) ? (
                        <button onClick={() => openSettlement(inv)} className="px-3 py-1 rounded text-xs bg-emerald-700 text-white hover:bg-emerald-800">
                          {tx("Enregistrer règlement")}
                        </button>
                      ) : inv.balanceDue > 0 ? (
                        <span className="max-w-32 text-xs text-slate-500">
                          {tx("Règlement disponible le")} {txn(new Date(new Date(inv.dueDate).getTime() - 2 * 86_400_000).toLocaleDateString(appLocale()))}
                        </span>
                      ) : null
                    )}
                    {previewActive && (
                      <button
                        onClick={() => {
                          setPrintingInvoice(null);
                          setPreviewActive(false);
                          try { document.body.classList.remove('print-preview'); } catch {}
                        }}
                        className="px-3 py-1 bg-gray-500 text-white rounded text-xs hover:bg-gray-600"
                      >
                        {tx("Fermer aperçu")}
                      </button>
                    )}
                    {visitSummaries.find((visit) => visit.patientId === inv.patientId)?.patientWorkflowStatus !== "TERMINE" && (
                      <button
                        onClick={() => handlePrintVisit(visitSummaries.find((visit) => visit.patientId === inv.patientId)!)}
                        className="px-3 py-1 bg-emerald-600 text-white rounded text-xs hover:bg-emerald-700"
                      >
                        {tx("Imprimer visite")}
                      </button>
                    )}
                  </div>
                </td>
                </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      </div>
    </div>
    <div id="invoice-print-area">
      {printingInvoice && (
        <InvoicePrintTemplate
          patientName={printingInvoice.patientName}
          patientPhone={printingInvoice.patientPhone}
          patientEmail={printingInvoice.patientEmail}
          patientCompany={printingInvoice.patientCompany}
          invoiceNumber={printingInvoice.invoiceNumber}
          invoiceType={printingInvoice.type}
          totalAmount={printingInvoice.totalAmount}
          balanceDue={printingInvoice.balanceDue}
          status={printingInvoice.status}
          issuedAt={printingInvoice.issuedAt}
          dueDate={printingInvoice.dueDate}
          remarks={printingInvoice.remarks}
          clinicBranding={printBranding}
          invoiceId={printingInvoice.id}
          invoicePosition={printingInvoicePosition}
          invoiceLines={printingInvoice.invoiceLines}
          payments={printingInvoice.payments}
          fiscal={printFiscal}
        />
      )}
      {printingVisit && (
        <InvoicePrintTemplate
          patientName={printingVisit.patientName}
          patientPhone={printingVisit.patientPhone}
          patientEmail={printingVisit.patientEmail}
          invoiceType="SYNTHESE_VISITE"
          totalAmount={printingVisit.totalAmount}
          balanceDue={printingVisit.balanceDue}
          status={printingVisit.status}
          issuedAt={new Date().toISOString()}
          dueDate={new Date().toISOString()}
          clinicBranding={printBranding}
          invoiceId={printingVisit.patientId}
          invoicePosition={1}
          visitItems={printingVisit.invoices.map((invoice) => {
            const paidAmount = (invoice.payments || []).reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
            const balanceDue = Math.max(Number(invoice.totalAmount || 0) - paidAmount, 0);
            const itemStatus = balanceDue <= 0 ? "PAID" : paidAmount > 0 ? "PARTIALLY_PAID" : "PENDING";
            return {
              description: buildFrenchVisitDescription(invoice),
              amount: Number(invoice.totalAmount || 0),
              paidAmount,
              balanceDue,
              status: itemStatus,
              issuedAt: invoice.issuedAt,
              invoiceNumber: invoice.invoiceNumber,
            };
          })}
          visitTotalAmount={printingVisit.totalAmount}
          visitPaidAmount={printingVisit.paidAmount}
          visitBalanceDue={printingVisit.balanceDue}
          visitWorkflowStatus={printingVisit.patientWorkflowStatus}
        />
      )}
    </div>
    <Modal isOpen={Boolean(settlementInvoice)} onClose={() => !settlementSaving && setSettlementInvoice(null)} className="max-w-lg p-6">
      {settlementInvoice && (
        <section>
          <p className="text-xs font-bold uppercase tracking-[.16em] text-aulia-teal">{tx("Aulia Care · règlement entreprise")}</p>
          <h2 className="mt-2 text-xl font-bold text-slate-900 dark:text-white">{tx("Confirmer le paiement")}</h2>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
            {txn(settlementInvoice.patientCompany) || tx("Entreprise abonnée")} {tx("· solde actuel :")} <strong>{txn(Number(settlementInvoice.balanceDue).toLocaleString(appLocale()))} {tx("CDF")}</strong>
          </p>
          <p className="mt-1 text-sm text-slate-500">{tx("Échéance :")} {txn(new Date(settlementInvoice.dueDate).toLocaleDateString(appLocale()))}</p>
          <label className="mt-5 flex items-center gap-3 rounded-xl border border-slate-200 p-3 text-sm font-medium dark:border-slate-700">
            <input type="checkbox" checked={settlementIsFull} onChange={(event) => setSettlementIsFull(event.target.checked)} />
            {tx("L’entreprise a réglé la totalité de la facture.")}
          </label>
          {!settlementIsFull && (
            <label className="mt-4 block text-sm font-medium text-slate-700 dark:text-slate-200">
              {tx("Montant effectivement versé (CDF)")}
              <input type="number" min="1" max={Number(settlementInvoice.balanceDue)} value={settlementAmount} onChange={(event) => setSettlementAmount(event.target.value)} className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-2 dark:border-slate-700 dark:bg-slate-900" />
            </label>
          )}
          <div className="mt-6 flex justify-end gap-3">
            <button type="button" onClick={() => setSettlementInvoice(null)} disabled={settlementSaving} className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-bold dark:border-slate-700">{tx("Annuler")}</button>
            <button type="button" onClick={settleSubscriptionInvoice} disabled={settlementSaving} className="rounded-xl bg-aulia-teal px-4 py-2 text-sm font-bold text-white disabled:opacity-60">
              {settlementSaving ? tx("Enregistrement…") : settlementIsFull ? tx("Confirmer le règlement total") : tx("Enregistrer le paiement partiel")}
            </button>
          </div>
        </section>
      )}
    </Modal>
    </>
  );
};

export default FacturationCaissier;

