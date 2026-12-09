import { BRAND_FONT } from "../../config/brand";
import React from "react";
import type { ClinicDocumentBranding } from "../../utils/clinicDocumentBranding";
import { appLocale, tr, tx, txn } from "../../i18n";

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

interface HistoryPrintProps {
  records: HistoryRecord[];
  clinicName?: string;
  clinicAddress?: string;
  clinicPhone?: string;
  printDate?: string;
  clinicBranding?: ClinicDocumentBranding | null;
}

export const HistoryPrintTemplate: React.FC<HistoryPrintProps> = ({
  records,
  printDate = new Date().toLocaleDateString(appLocale()),
  clinicBranding,
}) => {
  const clinic: ClinicDocumentBranding = clinicBranding || { name: "Aulia Care" };
  const clinicName = clinic.brandDisplayName || clinic.name || "Aulia Care";
  const clinicAddress = [clinic.address, clinic.city].filter(Boolean).join(", ");
  const totalPayments = records
    .filter((r) => r.type === "payment")
    .reduce((sum, r) => sum + Number(r.amount || 0), 0);
  const totalInvoices = records
    .filter((r) => r.type === "invoice")
    .reduce((sum, r) => sum + Number(r.amount || 0), 0);

  return (
    <div
      style={{
        fontFamily: BRAND_FONT,
        maxWidth: "210mm",
        margin: "0 auto",
        backgroundColor: "#fff",
        color: "#000",
      }}
    >
      {/* Header */}
      <table style={{ width: "100%", marginBottom: "5mm" }}>
        <tbody>
          <tr>
            <td style={{ width: "50%" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "10px" }}><img src={clinic.documentLogoUrl || "/images/logo/icone.png"} alt={tx("Logo")} style={{ width: 42, height: 42, objectFit: "contain" }} /><div><strong style={{ fontSize: "15px", color: "#0D9488" }}>{txn(clinicName)}</strong><div style={{ fontSize: "10px", color: "#64748b" }}>{txn(clinicAddress) || txn(clinic.phone) || ""}</div></div></div>
            </td>
            <td style={{ width: "50%", textAlign: "right" }}>
              <h2 style={{ margin: "0", fontSize: "18px", fontWeight: "bold" }}>{tx("HISTORIQUE CAISSE")}</h2>
              <p style={{ margin: "2px 0", fontSize: "11px" }}>{tx("Date d'impression:")} {txn(printDate)}</p>
            </td>
          </tr>
        </tbody>
      </table>

      <div style={{ borderTop: "2px solid #333", borderBottom: "2px solid #333", margin: "10mm 0", padding: "5mm 0" }}></div>

      {/* Summary */}
      <div style={{ marginBottom: "10mm", fontSize: "11px" }}>
        <table style={{ width: "100%", marginBottom: "5mm" }}>
          <tbody>
            <tr style={{ backgroundColor: "#f0f0f0" }}>
              <td style={{ padding: "3mm", fontWeight: "bold", borderRight: "1px solid #ddd" }}>
                {tx("Total Paiements (")}{records.filter((r) => r.type === "payment").length})
              </td>
              <td style={{ padding: "3mm", textAlign: "right", fontWeight: "bold", color: "#4caf50" }}>
                {txn(totalPayments.toLocaleString(appLocale(), { minimumFractionDigits: 0 }))} {tx("CDF")}
              </td>
            </tr>
            <tr>
              <td style={{ padding: "3mm", fontWeight: "bold", borderRight: "1px solid #ddd" }}>
                {tx("Total Factures (")}{records.filter((r) => r.type === "invoice").length})
              </td>
              <td style={{ padding: "3mm", textAlign: "right", fontWeight: "bold", color: "#ff9800" }}>
                {txn(totalInvoices.toLocaleString(appLocale(), { minimumFractionDigits: 0 }))} {tx("CDF")}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      {/* Records Table */}
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "10px", marginBottom: "10mm" }}>
        <thead>
          <tr style={{ backgroundColor: "#f0f0f0", borderBottom: "1px solid #333" }}>
            <th style={{ padding: "3mm", textAlign: "left", borderRight: "1px solid #ddd" }}>{tx("Date & Heure")}</th>
            <th style={{ padding: "3mm", textAlign: "left", borderRight: "1px solid #ddd" }}>{tx("Type")}</th>
            <th style={{ padding: "3mm", textAlign: "left", borderRight: "1px solid #ddd" }}>{tx("Patient")}</th>
            <th style={{ padding: "3mm", textAlign: "left", borderRight: "1px solid #ddd" }}>{tx("Entreprise")}</th>
            <th style={{ padding: "3mm", textAlign: "left", borderRight: "1px solid #ddd" }}>{tx("Méthode")}</th>
            <th style={{ padding: "3mm", textAlign: "left", borderRight: "1px solid #ddd" }}>{tx("Référence")}</th>
            <th style={{ padding: "3mm", textAlign: "right" }}>{tx("Montant (FC)")}</th>
          </tr>
        </thead>
        <tbody>
          {records.length === 0 ? (
            <tr>
              <td colSpan={6} style={{ padding: "3mm", textAlign: "center", color: "#999" }}>
                {tx("Aucun historique à afficher")}
              </td>
            </tr>
          ) : (
            records.map((record) => (
              <tr key={record.id} style={{ borderBottom: "1px solid #ddd" }}>
                <td style={{ padding: "3mm", borderRight: "1px solid #ddd" }}>
                  {txn(new Date(record.createdAt).toLocaleDateString(appLocale()))}
                  <br />
                  {txn(new Date(record.createdAt).toLocaleTimeString(appLocale(), {
                    hour: "2-digit",
                    minute: "2-digit",
                  }))}
                </td>
                <td style={{ padding: "3mm", borderRight: "1px solid #ddd" }}>
                  <span
                    style={{
                      display: "inline-block",
                      padding: "1mm 2mm",
                      borderRadius: "2mm",
                      fontSize: "9px",
                      fontWeight: "bold",
                      backgroundColor: record.type === "payment" ? "#c8e6c9" : "#ffe0b2",
                      color: record.type === "payment" ? "#1b5e20" : "#e65100",
                    }}
                  >
                    {record.type === "payment" ? tx("PAIEMENT") : tx("FACTURE")}
                  </span>
                </td>
                <td style={{ padding: "3mm", borderRight: "1px solid #ddd" }}>
                  {txn(record.patientName)}
                  {record.patientPhone && <br />}
                  {record.patientPhone && <span style={{ fontSize: "9px", color: "#666" }}>{txn(record.patientPhone)}</span>}
                </td>
                <td style={{ padding: "3mm", borderRight: "1px solid #ddd" }}>
                  {txn(record.patientCompany) || "—"}
                </td>
                <td style={{ padding: "3mm", borderRight: "1px solid #ddd" }}>
                  {txn(record.method) || txn(record.invoiceType) || "—"}
                </td>
                <td style={{ padding: "3mm", borderRight: "1px solid #ddd" }}>
                  {txn(record.reference) || "—"}
                </td>
                <td style={{ padding: "3mm", textAlign: "right", fontWeight: "bold" }}>
                  {txn(record.amount.toLocaleString(appLocale(), { minimumFractionDigits: 0 }))}
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>

      {/* Footer */}
      <div style={{ borderTop: "1px solid #ddd", paddingTop: "5mm", fontSize: "10px", color: "#666", textAlign: "center" }}>
        <p style={{ margin: "0" }}>{tx("Imprimé le")} {txn(printDate)} {tx("à")} {txn(new Date().toLocaleTimeString(appLocale(), { hour: "2-digit", minute: "2-digit" }))}</p>
        <p style={{ margin: "2mm 0" }}>{txn(clinic.documentFooter) || tr("{0} — Document administratif officiel", clinicName)}</p>
      </div>

      {/* Print Styles */}
      <style>
        {`
          @media print {
            body { margin: 0; padding: 0; }
            div { page-break-inside: avoid; }
            table { page-break-inside: avoid; }
          }
        `}
      </style>
    </div>
  );
};
