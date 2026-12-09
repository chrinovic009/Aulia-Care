import { BRAND_FONT, BRAND_COLORS } from "../../config/brand";
import React from "react";
import { formatInvoiceId } from "../../utils/formatId";
import type { ClinicDocumentBranding } from "../../utils/clinicDocumentBranding";
import type { FiscalInvoice } from "../../api/hospitalFlows";
import { appLocale, tr, tx, txn } from "../../i18n";

interface InvoicePrintProps {
  /** DGI mention and, once normalised, the elements printed by the fiscal device. */
  fiscal?: FiscalInvoice | null;
  patientName: string;
  patientPhone?: string;
  patientEmail?: string;
  patientCompany?: string | null;
  invoiceNumber?: string;
  invoiceType: string;
  totalAmount: number;
  balanceDue: number;
  status: string;
  issuedAt: string;
  dueDate: string;
  remarks?: string;
  clinicName?: string;
  clinicAddress?: string;
  clinicPhone?: string;
  clinicEmail?: string;
  invoiceId: string;
  invoicePosition?: number;
  invoiceLines?: Array<{
    id: string;
    label: string;
    quantity: number;
    unitPrice: number;
    totalAmount: number;
  }>;
  payments?: Array<{
    id: string;
    amount: number;
    method: string;
    paidAt: string;
    reference?: string;
  }>;
  visitItems?: Array<{
    description: string;
    amount: number;
    paidAmount?: number;
    balanceDue?: number;
    status?: string;
    issuedAt?: string;
    invoiceNumber?: string;
  }>;
  visitTotalAmount?: number;
  visitPaidAmount?: number;
  visitBalanceDue?: number;
  visitWorkflowStatus?: string | null;
  clinicBranding?: ClinicDocumentBranding | null;
}

const normalizeText = (value?: string | null) =>
  (value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

const buildFrenchDescription = (invoiceType: string, remarks?: string) => {
  const normalizedType = normalizeText(invoiceType);
  const normalizedRemarks = normalizeText(remarks);

  if (normalizedType.includes("laboratoire") || normalizedRemarks.includes("laboratoire") || normalizedType.includes("lab")) {
    if (normalizedRemarks.includes("hematologie") || normalizedRemarks.includes("hematologie")) {
      return { label: "Laboratoire", detail: "Examen d'hématologie" };
    }
    if (normalizedRemarks.includes("biochimie") || normalizedRemarks.includes("chimie")) {
      return { label: "Laboratoire", detail: "Analyse biochimique" };
    }
    return { label: "Laboratoire", detail: "Examen de laboratoire" };
  }

  if (normalizedType.includes("pharm") || normalizedRemarks.includes("pharmacie") || normalizedRemarks.includes("medicament")) {
    if (normalizedRemarks.includes("quinine")) {
      return { label: "Pharmacie", detail: "Quinine 300 mg" };
    }
    if (normalizedRemarks.includes("antibiotique")) {
      return { label: "Pharmacie", detail: "Antibiotique" };
    }
    return { label: "Pharmacie", detail: "Médicament" };
  }

  if (normalizedType.includes("radio") || normalizedRemarks.includes("imagerie") || normalizedRemarks.includes("radiologie")) {
    return { label: "Imagerie", detail: "Examen d'imagerie" };
  }

  if (normalizedType.includes("consult") || normalizedRemarks.includes("consultation") || normalizedRemarks.includes("medecin")) {
    return { label: "Consultation", detail: "Consultation médicale" };
  }

  if (normalizedRemarks.includes("hospitalisation") || normalizedRemarks.includes("admission")) {
    return { label: "Admission", detail: "Frais d'admission" };
  }

  return { label: "Service médical", detail: "Prestation clinique" };
};

export const InvoicePrintTemplate: React.FC<InvoicePrintProps> = ({
  patientName,
  patientPhone,
  patientEmail,
  patientCompany,
  invoiceNumber,
  invoiceType,
  totalAmount,
  status,
  issuedAt,
  dueDate,
  remarks,
  clinicName,
  clinicAddress,
  clinicPhone,
  clinicEmail,
  invoicePosition,
  invoiceLines,
  payments,
  visitItems,
  visitTotalAmount,
  clinicBranding,
  fiscal,
}) => {
  const resolvedBranding: ClinicDocumentBranding = clinicBranding || { name: "Aulia Care" };
  const [firstName, ...restNames] = patientName.trim().split(/\s+/);
  const displayInvoiceId = invoiceNumber || formatInvoiceId(invoicePosition || 1, {
    firstName,
    lastName: restNames[restNames.length - 1] || "",
  });
  const defaultDescription = buildFrenchDescription(invoiceType, remarks);
  const invoiceTypeLabel = invoiceType === "ADMISSION_FEE" ? "Frais d'Admission" : invoiceType;
  // The saved hospital identity always wins over legacy print props.
  const clinicDisplayName = resolvedBranding.brandDisplayName || resolvedBranding.name || clinicName || "Aulia Care";
  const clinicDisplayAddress = [resolvedBranding.address, resolvedBranding.city, resolvedBranding.country].filter(Boolean).join(", ") || clinicAddress || "Coordonnées non renseignées";
  const clinicDisplayPhone = resolvedBranding.phone || clinicPhone || "Non renseigné";
  const clinicDisplayEmail = resolvedBranding.email || clinicEmail || "Non renseigné";
  const legalReferences = [["RCCM", resolvedBranding.rccmNumber], ["NIF", resolvedBranding.taxNumber], ["ID", resolvedBranding.nationalIdNumber]].filter(([, value]) => Boolean(value)).map(([label, value]) => `${label}: ${value}`).join(" · ");

  return (
    <div
      style={{
        fontFamily: BRAND_FONT,
        width: "100%",
        maxWidth: "210mm",
        margin: "0 auto",
        padding: "8mm",
        backgroundColor: BRAND_COLORS.paper,
        color: BRAND_COLORS.printInk,
        pageBreakInside: "avoid",
        breakInside: "avoid",
      }}
    >
      {/* Header similar to template */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "8mm" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
          <div style={{ width: 72, height: 72, background: BRAND_COLORS.printHeading, color: BRAND_COLORS.paper, display: "flex", alignItems: "center", justifyContent: "center", borderRadius: 6 }}>
            <img src={resolvedBranding.documentLogoUrl || "/images/logo/icone.png"} alt={tx("logo de l'établissement")} style={{ width: 54, height: 54, objectFit: "contain" }} />
          </div>
          <div>
            <div style={{ fontSize: 20, fontWeight: 800, color: BRAND_COLORS.primary }}>{txn(clinicDisplayName)}</div>
            <div style={{ fontSize: 11, color: BRAND_COLORS.printMuted, lineHeight: 1.4 }}>{txn(clinicDisplayAddress)}</div>
            <div style={{ fontSize: 11, color: BRAND_COLORS.printMuted }}>{tx("Tel:")} {txn(clinicDisplayPhone)} | {txn(clinicDisplayEmail)}</div>
            {legalReferences && <div style={{ fontSize: 10, color: BRAND_COLORS.printMuted, marginTop: 3 }}>{txn(legalReferences)}</div>}
          </div>
        </div>
        <div style={{ textAlign: "right" }}>
          <div style={{ background: BRAND_COLORS.printHeading, color: BRAND_COLORS.paper, padding: "10px 14px", borderRadius: 6, minWidth: 200 }}>
            <div style={{ fontSize: 12, opacity: 0.9 }}>{tx("N° DOCUMENT")}</div>
            <div style={{ fontSize: 18, fontWeight: 800 }}>{txn(displayInvoiceId)}</div>
            <div style={{ marginTop: 6, fontSize: 11, opacity: 0.85 }}>{tx("DATE")} {txn(new Date(issuedAt).toLocaleDateString(appLocale()))}</div>
          </div>
        </div>
      </div>

      {/* Invoice Details (Invoice To / Invoice To layout) */}
      <div style={{ display: "flex", gap: "12px", marginBottom: "10mm" }}>
        <div style={{ flex: 1, border: `1px solid ${BRAND_COLORS.printBorder}`, padding: "8px" }}>
          <div style={{ fontSize: 10, fontWeight: 800, color: BRAND_COLORS.printHeading }}>{tx("PATIENT")}</div>
          <div style={{ marginTop: 6, fontSize: 11, fontWeight: 700 }}>{txn(patientName)}</div>
          <div style={{ fontSize: 11, color: BRAND_COLORS.printMuted }}>{txn(patientPhone) || "-"}</div>
          <div style={{ fontSize: 11, color: BRAND_COLORS.printMuted }}>{txn(patientEmail) || "-"}</div>
          {patientCompany && <div style={{ marginTop: 5, fontSize: 11, fontWeight: 700, color: BRAND_COLORS.primary }}>{tx("Entreprise abonnée :")} {txn(patientCompany)}</div>}
        </div>
        <div style={{ flex: 1, border: `1px solid ${BRAND_COLORS.printBorder}`, padding: "8px" }}>
          <div style={{ fontSize: 10, fontWeight: 800, color: BRAND_COLORS.printHeading }}>{tx("ÉTABLISSEMENT ÉMETTEUR")}</div>
          <div style={{ marginTop: 6, fontSize: 11, fontWeight: 700, color: BRAND_COLORS.primary }}>{txn(clinicDisplayName)}</div>
          <div style={{ fontSize: 11, color: BRAND_COLORS.printMuted }}>{txn(clinicDisplayAddress)}</div>
          <div style={{ fontSize: 11, color: BRAND_COLORS.printMuted }}>{tx("Tel:")} {txn(clinicDisplayPhone)}</div>
        </div>
      </div>

      <table style={{ width: "100%", marginBottom: "6mm", fontSize: "11px" }}>
        <tbody>
          <tr>
            <td style={{ paddingBottom: "3mm" }}>
              <strong>{tx("Numéro de facture:")}</strong>
            </td>
            <td style={{ paddingBottom: "3mm", textAlign: "right" }}>
              {txn(displayInvoiceId)}
            </td>
          </tr>
          <tr>
            <td style={{ paddingBottom: "3mm" }}>
              <strong>{tx("Type de facture:")}</strong>
            </td>
            <td style={{ paddingBottom: "3mm", textAlign: "right" }}>
              {txn(invoiceTypeLabel)}
            </td>
          </tr>
          <tr>
            <td style={{ paddingBottom: "3mm" }}>
              <strong>{tx("Statut:")}</strong>
            </td>
            <td style={{ paddingBottom: "3mm", textAlign: "right" }}>
              {txn(status)}
            </td>
          </tr>
          <tr>
            <td style={{ paddingBottom: "3mm" }}>
              <strong>{tx("Date d'émission:")}</strong>
            </td>
            <td style={{ paddingBottom: "3mm", textAlign: "right" }}>
              {txn(new Date(issuedAt).toLocaleDateString(appLocale()))}
            </td>
          </tr>
          <tr>
            <td style={{ paddingBottom: "3mm" }}>
              <strong>{tx("Date d'échéance:")}</strong>
            </td>
            <td style={{ paddingBottom: "3mm", textAlign: "right" }}>
              {txn(new Date(dueDate).toLocaleDateString(appLocale()))}
            </td>
          </tr>
          <tr>
            <td colSpan={2} style={{ height: "5mm" }}></td>
          </tr>
        </tbody>
      </table>

      {/* Invoice Items: prefer invoiceLines (detailed), else visitItems */}
      <table style={{ width: "100%", marginBottom: "10mm", borderCollapse: "collapse", fontSize: "11px", pageBreakInside: "avoid" }}>
        <thead>
          <tr style={{ backgroundColor: BRAND_COLORS.printHeading, color: BRAND_COLORS.paper }}>
            <th style={{ padding: "10px", textAlign: "left" }}>{tx("DESCRIPTION")}</th>
            <th style={{ padding: "10px", textAlign: "center", width: 80 }}>{tx("QTY")}</th>
            <th style={{ padding: "10px", textAlign: "right", width: 120 }}>{tx("PRIX (CDF)")}</th>
            <th style={{ padding: "10px", textAlign: "right", width: 120 }}>{tx("TOTAL (CDF)")}</th>
          </tr>
        </thead>
        <tbody>
          {invoiceLines && invoiceLines.length > 0 ? (
            invoiceLines.map((line) => (
              <tr key={line.id} style={{ borderBottom: `1px solid ${BRAND_COLORS.printBorder}` }}>
                <td style={{ padding: "8px" }}>{txn(line.label)}</td>
                <td style={{ padding: "8px", textAlign: "center" }}>{txn(line.quantity) ?? 1}</td>
                <td style={{ padding: "8px", textAlign: "right" }}>{txn(Number(line.unitPrice || 0).toLocaleString(appLocale(), { minimumFractionDigits: 0 }))} {tx("CDF")}</td>
                <td style={{ padding: "8px", textAlign: "right", fontWeight: 700 }}>{txn(Number(line.totalAmount || (line.unitPrice * (line.quantity || 1))).toLocaleString(appLocale(), { minimumFractionDigits: 0 }))} {tx("CDF")}</td>
              </tr>
            ))
          ) : visitItems && visitItems.length > 0 ? (
            visitItems.map((item, index) => (
              <tr key={`${item.description}-${index}`} style={{ borderBottom: `1px solid ${BRAND_COLORS.printBorder}` }}>
                <td style={{ padding: "8px" }}>{txn((item.description || defaultDescription.label).split("||")[0])}</td>
                <td style={{ padding: "8px", textAlign: "center" }}>1</td>
                <td style={{ padding: "8px", textAlign: "right" }}>{txn(Number(item.amount || 0).toLocaleString(appLocale(), { minimumFractionDigits: 0 }))} {tx("CDF")}</td>
                <td style={{ padding: "8px", textAlign: "right", fontWeight: 700 }}>{txn(Number(item.amount || 0).toLocaleString(appLocale(), { minimumFractionDigits: 0 }))} {tx("CDF")}</td>
              </tr>
            ))
          ) : (
            <tr style={{ borderBottom: `1px solid ${BRAND_COLORS.printBorder}` }}>
              <td style={{ padding: "8px" }}>{txn(defaultDescription.label)}</td>
              <td style={{ padding: "8px", textAlign: "center" }}>1</td>
              <td style={{ padding: "8px", textAlign: "right" }}>{txn(totalAmount.toLocaleString(appLocale(), { minimumFractionDigits: 0 }))} {tx("CDF")}</td>
              <td style={{ padding: "8px", textAlign: "right", fontWeight: 700 }}>{txn(totalAmount.toLocaleString(appLocale(), { minimumFractionDigits: 0 }))} {tx("CDF")}</td>
            </tr>
          )}
        </tbody>
      </table>

      {/* Totals */}
      {/* Totals and payment method */}
      <div style={{ display: "flex", gap: "12px", alignItems: "flex-start", marginBottom: "14mm" }}>
        <div style={{ flex: 1 }}>
          <div style={{ border: `1px solid ${BRAND_COLORS.printBorder}`, padding: "10px" }}>
            <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6 }}>{tx("PAYMENT METHOD")}</div>
            {payments && payments.length > 0 ? (
              payments.map((p) => (
                <div key={p.id} style={{ fontSize: 11, color: BRAND_COLORS.printSecondary, marginBottom: 4 }}>
                  {txn(p.method)} — {txn(Number(p.amount).toLocaleString(appLocale()))} {tx("CDF")} {p.reference ? `(${p.reference})` : ""}
                </div>
              ))
            ) : (
              <div style={{ fontSize: 11, color: BRAND_COLORS.printMuted }}>{tx("Cash / Carte / Virement")}</div>
            )}
          </div>
        </div>
        <div style={{ width: 320 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
            <div style={{ fontSize: 12 }}>{tx("Subtotal")}</div>
            <div style={{ fontWeight: 700 }}>{txn((visitItems ? visitTotalAmount ?? totalAmount : totalAmount).toLocaleString(appLocale()))} {tx("CDF")}</div>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
            <div style={{ fontSize: 12 }}>{tx("Tax")}</div>
            <div style={{ fontWeight: 700 }}>{tx("0 CDF")}</div>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", background: BRAND_COLORS.printTotal, padding: "10px", borderRadius: 6 }}>
            <div style={{ fontSize: 14, fontWeight: 800 }}>{tx("TOTAL À PAYER")}</div>
            <div style={{ fontSize: 16, fontWeight: 900 }}>{txn((visitItems ? visitTotalAmount ?? totalAmount : totalAmount).toLocaleString(appLocale()))} {tx("CDF")}</div>
          </div>
        </div>
      </div>

      {/* Remarks */}
      {remarks && (
        <div style={{ marginBottom: "10mm", fontSize: "10px", borderTop: `1px solid ${BRAND_COLORS.printRule}`, paddingTop: "5mm" }}>
          <strong>{tx("Remarques:")}</strong>
          <p style={{ margin: "2mm 0", whiteSpace: "pre-wrap" }}>{txn(remarks)}</p>
        </div>
      )}

      {fiscal?.mention && (
        <div style={{ marginBottom: "6mm", fontSize: "10px", border: `1px solid ${BRAND_COLORS.printRule}`, padding: "3mm" }}>
          <strong>{txn(fiscal.mention)}</strong>
          {fiscal.normalization && (
            <p style={{ margin: "2mm 0 0" }}>
              {tx("Code DEF/DGI :")} {txn(fiscal.normalization.defCode)} {tx("· Compteurs :")} {txn(fiscal.normalization.defCounters)} {tx("· DEF :")} {txn(fiscal.normalization.defNim)} · {txn(new Date(fiscal.normalization.defDateTime).toLocaleString(appLocale()))}
              {fiscal.normalization.buyerNif ? tr(" · NIF acheteur : {0}", fiscal.normalization.buyerNif) : ""}{fiscal.nif ? tr(" · NIF vendeur : {0}", fiscal.nif) : ""}
            </p>
          )}
        </div>
      )}

      {/* Footer */}
      <div style={{ marginTop: "15mm", textAlign: "center", fontSize: "10px", color: BRAND_COLORS.printFooter, borderTop: `1px solid ${BRAND_COLORS.printRule}`, paddingTop: "5mm" }}>
        <p style={{ margin: "0" }}>{txn(resolvedBranding.documentFooter) || tx("Merci de votre confiance. Document officiel généré par Aulia Care.")}</p>
        <p style={{ margin: "2mm 0" }}>{txn(clinicDisplayName)} {tx("— Tous droits réservés")}</p>
        <p style={{ margin: "2mm 0", color: BRAND_COLORS.printFaint }}>{tx("Facture n°")} {txn(displayInvoiceId)}</p>
      </div>

      {/* Print Styles */}
      <style>
        {`
          @page { size: A4; margin: 8mm; }
          @media print {
            body { margin: 0 !important; padding: 0 !important; }
            div, table, tr, td, th, thead, tbody, tfoot, p, h1, h2, h3 {
              break-inside: avoid;
              page-break-inside: avoid;
            }
          }
        `}
      </style>
    </div>
  );
};
