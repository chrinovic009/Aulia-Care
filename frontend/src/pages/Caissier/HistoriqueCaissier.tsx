import React, { useEffect, useState, useMemo } from "react";
import { fetchAllPayments, fetchAllInvoices } from "../../api/cashier";
import { HistoryPrintTemplate } from "./HistoryPrintTemplate";
import { getClinicDocumentBranding, type ClinicDocumentBranding } from "../../utils/clinicDocumentBranding";
import { appLocale, tx, txn } from "../../i18n";

interface HistoryRecord {
  id: string;
  type: "payment" | "invoice";
  patientName: string;
  patientCompany?: string | null;
  patientPhone?: string;
  patientEmail?: string;
  amount: number;
  status?: string;
  method?: string;
  reference?: string;
  createdAt: string;
  invoiceType?: string;
}

const HistoriqueCaissier: React.FC = () => {
  const [payments, setPayments] = useState<any[]>([]);
  const [invoices, setInvoices] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [companyFilter, setCompanyFilter] = useState("");
  const [filterType, setFilterType] = useState<"ALL" | "PAYMENT" | "INVOICE">("ALL");
  const [dateRange, setDateRange] = useState<"ALL" | "TODAY" | "WEEK" | "MONTH">("ALL");
  const [printingData, setPrintingData] = useState<HistoryRecord[] | null>(null);
  const [printBranding, setPrintBranding] = useState<ClinicDocumentBranding | null>(null);

  const load = async () => {
    try {
      setLoading(true);
      setError(null);
      const [paymentsData, invoicesData] = await Promise.all([fetchAllPayments(), fetchAllInvoices()]);
      setPayments(paymentsData);
      setInvoices(invoicesData);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Erreur lors du chargement de l'historique";
      setError(message);
      console.error("Error loading history data:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    const interval = setInterval(load, 30000); // Refresh every 30 seconds
    return () => clearInterval(interval);
  }, []);

  const combined = useMemo((): HistoryRecord[] => {
    const combined: HistoryRecord[] = [
      ...payments.map((p) => ({
        id: p.id,
        type: "payment" as const,
        patientName: p.patientName,
        patientCompany: p.patientCompany || null,
        patientPhone: p.patientPhone,
        patientEmail: p.patientEmail,
        amount: p.amount,
        method: p.method,
        reference: p.reference,
        createdAt: p.createdAt,
      })),
      ...invoices.map((i) => ({
        id: i.id,
        type: "invoice" as const,
        patientName: i.patientName,
        patientCompany: i.patientCompany || null,
        patientPhone: i.patientPhone,
        patientEmail: i.patientEmail,
        amount: i.totalAmount,
        status: i.status,
        invoiceType: i.type,
        createdAt: i.createdAt,
      })),
    ];

    return combined.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [payments, invoices]);

  const filtered = useMemo(() => {
    let results = combined;

    // Filter by type
    if (filterType !== "ALL") {
      results = results.filter((r) => r.type === filterType.toLowerCase());
    }

    // Filter by date range
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const weekAgo = new Date(today.getTime() - 7 * 24 * 60 * 60 * 1000);
    const monthAgo = new Date(today.getFullYear(), today.getMonth() - 1, today.getDate());

    if (dateRange === "TODAY") {
      results = results.filter((r) => new Date(r.createdAt) >= today);
    } else if (dateRange === "WEEK") {
      results = results.filter((r) => new Date(r.createdAt) >= weekAgo);
    } else if (dateRange === "MONTH") {
      results = results.filter((r) => new Date(r.createdAt) >= monthAgo);
    }

    // Filter by company / subscriber
    if (companyFilter) {
      const companyQuery = companyFilter.toLowerCase();
      results = results.filter((r) => (r.patientCompany || "").toLowerCase().includes(companyQuery));
    }

    // Filter by search query
    if (query) {
      const q = query.toLowerCase();
      results = results.filter(
        (r) =>
          (r.patientName || "").toLowerCase().includes(q) ||
          (r.patientCompany || "").toLowerCase().includes(q) ||
          (r.patientPhone || "").toLowerCase().includes(q) ||
          (r.reference || "").toLowerCase().includes(q) ||
          (r.id || "").toLowerCase().includes(q)
      );
    }

    return results;
  }, [combined, filterType, dateRange, query, companyFilter]);

  const totals = useMemo(() => {
    const paymentsTotalAmount = filtered
      .filter((r) => r.type === "payment")
      .reduce((sum, r) => sum + Number(r.amount || 0), 0);
    const invoicesTotalAmount = filtered
      .filter((r) => r.type === "invoice")
      .reduce((sum, r) => sum + Number(r.amount || 0), 0);
    const paymentsCount = filtered.filter((r) => r.type === "payment").length;
    const invoicesCount = filtered.filter((r) => r.type === "invoice").length;

    return {
      paymentsTotalAmount,
      invoicesTotalAmount,
      paymentsCount,
      invoicesCount,
      totalRecords: filtered.length,
    };
  }, [filtered]);

  const handlePrintHistory = async () => {
    setPrintBranding(await getClinicDocumentBranding());
    setPrintingData(filtered);
    setTimeout(() => {
      window.print();
      setPrintingData(null);
    }, 150);
  };

  if (loading) {
    return (
      <div className="p-4 sm:p-6 flex items-center justify-center h-screen">
        <div className="text-lg text-gray-600">{tx("Chargement de l'historique...")}</div>
      </div>
    );
  }

  return (
    <>
    <style>
      {`
        @media screen {
          #history-print-area { display: none; }
        }
        @media print {
          body { margin: 0; padding: 0; background: #fff; }
          #main-content { display: none !important; }
          #history-print-area { display: block !important; }
        }
      `}
    </style>
    <div id="main-content">
      <div className="p-4 sm:p-6">
        <div className="flex items-center justify-between mb-4">
          <h1 className="text-2xl font-semibold">{tx("Historique financier")}</h1>
        <button
          onClick={handlePrintHistory}
          className="px-4 py-2 bg-slate-900 text-white rounded hover:bg-slate-800 text-sm"
        >
          {tx("📄 Imprimer l'historique")}
        </button>
      </div>

      {error && (
        <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded text-sm text-red-700">
          {txn(error)}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 mb-4">
        <div className="p-3 bg-white rounded shadow text-center">
          <div className="text-sm text-gray-500">{tx("Paiements")}</div>
          <div className="text-xl font-bold text-green-600">{txn(totals.paymentsCount)}</div>
          <div className="text-sm text-gray-700">{txn(totals.paymentsTotalAmount.toLocaleString(undefined, { minimumFractionDigits: 0 }))} {tx("CDF")}</div>
        </div>
        <div className="p-3 bg-white rounded shadow text-center">
          <div className="text-sm text-gray-500">{tx("Factures")}</div>
          <div className="text-xl font-bold text-orange-600">{txn(totals.invoicesCount)}</div>
          <div className="text-sm text-gray-700">{txn(totals.invoicesTotalAmount.toLocaleString(undefined, { minimumFractionDigits: 0 }))} {tx("CDF")}</div>
        </div>
        <div className="p-3 bg-white rounded shadow text-center">
          <div className="text-sm text-gray-500">{tx("Total")}</div>
          <div className="text-xl font-bold">{txn(totals.totalRecords)}</div>
          <div className="text-sm text-gray-700">
            {txn((totals.paymentsTotalAmount + totals.invoicesTotalAmount).toLocaleString(undefined, { minimumFractionDigits: 0 }))} {tx("CDF")}
          </div>
        </div>
        <div className="p-3 bg-white rounded shadow text-center">
          <div className="text-sm text-gray-500">{tx("Solde net")}</div>
          <div className={`text-xl font-bold ${totals.paymentsTotalAmount >= totals.invoicesTotalAmount ? "text-green-600" : "text-red-600"}`}>
            {txn((totals.paymentsTotalAmount - totals.invoicesTotalAmount).toLocaleString(undefined, { minimumFractionDigits: 0 }))} {tx("CDF")}
          </div>
        </div>
      </div>

      <div className="mb-4 space-y-3">
        <div className="grid gap-2 lg:grid-cols-[1.5fr_1fr]">
          <input
            placeholder={tx("Rechercher transaction, patient, référence, ID...")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="w-full px-3 py-2 border rounded"
          />
          <input
            placeholder={tx("Filtrer par entreprise / assurance")}
            value={companyFilter}
            onChange={(e) => setCompanyFilter(e.target.value)}
            className="w-full px-3 py-2 border rounded"
          />
        </div>

        <div className="flex gap-2 flex-wrap">
          <div className="flex gap-2">
            <button
              onClick={() => setFilterType("ALL")}
              className={`px-4 py-2 rounded text-sm ${filterType === "ALL" ? "bg-slate-900 text-white" : "bg-white border"}`}
            >
              {tx("Tous")}
            </button>
            <button
              onClick={() => setFilterType("PAYMENT")}
              className={`px-4 py-2 rounded text-sm ${filterType === "PAYMENT" ? "bg-green-600 text-white" : "bg-white border"}`}
            >
              {tx("Paiements (")}{payments.length})
            </button>
            <button
              onClick={() => setFilterType("INVOICE")}
              className={`px-4 py-2 rounded text-sm ${filterType === "INVOICE" ? "bg-orange-600 text-white" : "bg-white border"}`}
            >
              {tx("Factures (")}{invoices.length})
            </button>
          </div>

          <div className="flex gap-2">
            <button
              onClick={() => setDateRange("TODAY")}
              className={`px-4 py-2 rounded text-sm ${dateRange === "TODAY" ? "bg-blue-600 text-white" : "bg-white border"}`}
            >
              {tx("Aujourd'hui")}
            </button>
            <button
              onClick={() => setDateRange("WEEK")}
              className={`px-4 py-2 rounded text-sm ${dateRange === "WEEK" ? "bg-blue-600 text-white" : "bg-white border"}`}
            >
              {tx("Cette semaine")}
            </button>
            <button
              onClick={() => setDateRange("MONTH")}
              className={`px-4 py-2 rounded text-sm ${dateRange === "MONTH" ? "bg-blue-600 text-white" : "bg-white border"}`}
            >
              {tx("Ce mois")}
            </button>
            <button
              onClick={() => setDateRange("ALL")}
              className={`px-4 py-2 rounded text-sm ${dateRange === "ALL" ? "bg-blue-600 text-white" : "bg-white border"}`}
            >
              {tx("Tous les temps")}
            </button>
          </div>
        </div>
      </div>

      <div className="overflow-x-auto overscroll-x-contain rounded bg-white shadow">
        <table className="w-full text-sm">
          <thead className="bg-gray-50">
            <tr>
              <th className="p-3 text-left">{tx("Date & Heure")}</th>
              <th className="p-3 text-left">{tx("Type")}</th>
              <th className="p-3 text-left">{tx("Patient")}</th>
              <th className="p-3 text-left">{tx("Entreprise")}</th>
              <th className="p-3 text-left">{tx("Téléphone")}</th>
              <th className="p-3 text-left">{tx("Méthode/Type")}</th>
              <th className="p-3 text-left">{tx("Référence")}</th>
              <th className="p-3 text-right">{tx("Montant (CDF)")}</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={8} className="p-4 text-sm text-gray-600 text-center">
                  {tx("Aucun historique trouvé.")}
                </td>
              </tr>
            ) : (
              filtered.map((record) => (
                <tr key={record.id} className="border-t hover:bg-gray-50">
                  <td className="p-3 text-sm">
                    <div>{txn(new Date(record.createdAt).toLocaleDateString(appLocale()))}</div>
                    <div className="text-xs text-gray-500">{txn(new Date(record.createdAt).toLocaleTimeString(appLocale()))}</div>
                  </td>
                  <td className="p-3">
                    <span
                      className={`px-2 py-1 text-xs font-medium rounded ${
                        record.type === "payment"
                          ? "bg-green-100 text-green-800"
                          : "bg-orange-100 text-orange-800"
                      }`}
                    >
                      {record.type === "payment" ? tx("PAIEMENT") : tx("FACTURE")}
                    </span>
                  </td>
                  <td className="p-3 font-medium">{txn(record.patientName)}</td>
                  <td className="p-3 text-sm">{txn(record.patientCompany) || "—"}</td>
                  <td className="p-3 text-sm">{txn(record.patientPhone) || "—"}</td>
                  <td className="p-3 text-sm">{txn(record.method) || txn(record.invoiceType) || "—"}</td>
                  <td className="p-3 text-sm">{txn(record.reference) || "—"}</td>
                  <td className="p-3 text-right font-medium">
                    {txn(record.amount.toLocaleString(undefined, { minimumFractionDigits: 0 }))} {tx("CDF")}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Hidden print area */}
      </div>
    </div>
    <div id="history-print-area">
      {printingData && <HistoryPrintTemplate records={printingData} clinicBranding={printBranding} />}
    </div>
    </>
  );
};

export default HistoriqueCaissier;

