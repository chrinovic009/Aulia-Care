import { BRAND_FONT, BRAND_COLORS } from "../../config/brand";
import React from "react";
import { formatInvoiceId } from "../../utils/formatId";
import type { ClinicDocumentBranding } from "../../utils/clinicDocumentBranding";
import type { FiscalInvoice } from "../../api/hospitalFlows";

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
            <img src={resolvedBranding.documentLogoUrl || "/images/logo/icone.png"} alt="logo de l'établissement" style={{ width: 54, height: 54, objectFit: "contain" }} />
          </div>
          <div>
            <div style={{ fontSize: 20, fontWeight: 800, color: BRAND_COLORS.primary }}>{clinicDisplayName}</div>
            <div style={{ fontSize: 11, color: BRAND_COLORS.printMuted, lineHeight: 1.4 }}>{clinicDisplayAddress}</div>
            <div style={{ fontSize: 11, color: BRAND_COLORS.printMuted }}>Tel: {clinicDisplayPhone} | {clinicDisplayEmail}</div>
            {legalReferences && <div style={{ fontSize: 10, color: BRAND_COLORS.printMuted, marginTop: 3 }}>{legalReferences}</div>}
          </div>
        </div>
        <div style={{ textAlign: "right" }}>
          <div style={{ background: BRAND_COLORS.printHeading, color: BRAND_COLORS.paper, padding: "10px 14px", borderRadius: 6, minWidth: 200 }}>
            <div style={{ fontSize: 12, opacity: 0.9 }}>N° DOCUMENT</div>
            <div style={{ fontSize: 18, fontWeight: 800 }}>{displayInvoiceId}</div>
            <div style={{ marginTop: 6, fontSize: 11, opacity: 0.85 }}>DATE {new Date(issuedAt).toLocaleDateString("fr-FR")}</div>
          </div>
        </div>
      </div>

      {/* Invoice Details (Invoice To / Invoice To layout) */}
      <div style={{ display: "flex", gap: "12px", marginBottom: "10mm" }}>
        <div style={{ flex: 1, border: `1px solid ${BRAND_COLORS.printBorder}`, padding: "8px" }}>
          <div style={{ fontSize: 10, fontWeight: 800, color: BRAND_COLORS.printHeading }}>PATIENT</div>
          <div style={{ marginTop: 6, fontSize: 11, fontWeight: 700 }}>{patientName}</div>
          <div style={{ fontSize: 11, color: BRAND_COLORS.printMuted }}>{patientPhone || "-"}</div>
          <div style={{ fontSize: 11, color: BRAND_COLORS.printMuted }}>{patientEmail || "-"}</div>
          {patientCompany && <div style={{ marginTop: 5, fontSize: 11, fontWeight: 700, color: BRAND_COLORS.primary }}>Entreprise abonnée : {patientCompany}</div>}
        </div>
        <div style={{ flex: 1, border: `1px solid ${BRAND_COLORS.printBorder}`, padding: "8px" }}>
          <div style={{ fontSize: 10, fontWeight: 800, color: BRAND_COLORS.printHeading }}>ÉTABLISSEMENT ÉMETTEUR</div>
          <div style={{ marginTop: 6, fontSize: 11, fontWeight: 700, color: BRAND_COLORS.primary }}>{clinicDisplayName}</div>
          <div style={{ fontSize: 11, color: BRAND_COLORS.printMuted }}>{clinicDisplayAddress}</div>
          <div style={{ fontSize: 11, color: BRAND_COLORS.printMuted }}>Tel: {clinicDisplayPhone}</div>
        </div>
      </div>

      <table style={{ width: "100%", marginBottom: "6mm", fontSize: "11px" }}>
        <tbody>
          <tr>
            <td style={{ paddingBottom: "3mm" }}>
              <strong>Numéro de facture:</strong>
            </td>
            <td style={{ paddingBottom: "3mm", textAlign: "right" }}>
              {displayInvoiceId}
            </td>
          </tr>
          <tr>
            <td style={{ paddingBottom: "3mm" }}>
              <strong>Type de facture:</strong>
            </td>
            <td style={{ paddingBottom: "3mm", textAlign: "right" }}>
              {invoiceTypeLabel}
            </td>
          </tr>
          <tr>
            <td style={{ paddingBottom: "3mm" }}>
              <strong>Statut:</strong>
            </td>
            <td style={{ paddingBottom: "3mm", textAlign: "right" }}>
              {status}
            </td>
          </tr>
          <tr>
            <td style={{ paddingBottom: "3mm" }}>
              <strong>Date d'émission:</strong>
            </td>
            <td style={{ paddingBottom: "3mm", textAlign: "right" }}>
              {new Date(issuedAt).toLocaleDateString("fr-FR")}
            </td>
          </tr>
          <tr>
            <td style={{ paddingBottom: "3mm" }}>
              <strong>Date d'échéance:</strong>
            </td>
            <td style={{ paddingBottom: "3mm", textAlign: "right" }}>
              {new Date(dueDate).toLocaleDateString("fr-FR")}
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
            <th style={{ padding: "10px", textAlign: "left" }}>DESCRIPTION</th>
            <th style={{ padding: "10px", textAlign: "center", width: 80 }}>QTY</th>
            <th style={{ padding: "10px", textAlign: "right", width: 120 }}>PRIX (CDF)</th>
            <th style={{ padding: "10px", textAlign: "right", width: 120 }}>TOTAL (CDF)</th>
          </tr>
        </thead>
        <tbody>
          {invoiceLines && invoiceLines.length > 0 ? (
            invoiceLines.map((line) => (
              <tr key={line.id} style={{ borderBottom: `1px solid ${BRAND_COLORS.printBorder}` }}>
                <td style={{ padding: "8px" }}>{line.label}</td>
                <td style={{ padding: "8px", textAlign: "center" }}>{line.quantity ?? 1}</td>
                <td style={{ padding: "8px", textAlign: "right" }}>{Number(line.unitPrice || 0).toLocaleString("fr-FR", { minimumFractionDigits: 0 })} CDF</td>
                <td style={{ padding: "8px", textAlign: "right", fontWeight: 700 }}>{Number(line.totalAmount || (line.unitPrice * (line.quantity || 1))).toLocaleString("fr-FR", { minimumFractionDigits: 0 })} CDF</td>
              </tr>
            ))
          ) : visitItems && visitItems.length > 0 ? (
            visitItems.map((item, index) => (
              <tr key={`${item.description}-${index}`} style={{ borderBottom: `1px solid ${BRAND_COLORS.printBorder}` }}>
                <td style={{ padding: "8px" }}>{(item.description || defaultDescription.label).split("||")[0]}</td>
                <td style={{ padding: "8px", textAlign: "center" }}>1</td>
                <td style={{ padding: "8px", textAlign: "right" }}>{Number(item.amount || 0).toLocaleString("fr-FR", { minimumFractionDigits: 0 })} CDF</td>
                <td style={{ padding: "8px", textAlign: "right", fontWeight: 700 }}>{Number(item.amount || 0).toLocaleString("fr-FR", { minimumFractionDigits: 0 })} CDF</td>
              </tr>
            ))
          ) : (
            <tr style={{ borderBottom: `1px solid ${BRAND_COLORS.printBorder}` }}>
              <td style={{ padding: "8px" }}>{defaultDescription.label}</td>
              <td style={{ padding: "8px", textAlign: "center" }}>1</td>
              <td style={{ padding: "8px", textAlign: "right" }}>{totalAmount.toLocaleString("fr-FR", { minimumFractionDigits: 0 })} CDF</td>
              <td style={{ padding: "8px", textAlign: "right", fontWeight: 700 }}>{totalAmount.toLocaleString("fr-FR", { minimumFractionDigits: 0 })} CDF</td>
            </tr>
          )}
        </tbody>
      </table>

      {/* Totals */}
      {/* Totals and payment method */}
      <div style={{ display: "flex", gap: "12px", alignItems: "flex-start", marginBottom: "14mm" }}>
        <div style={{ flex: 1 }}>
          <div style={{ border: `1px solid ${BRAND_COLORS.printBorder}`, padding: "10px" }}>
            <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6 }}>PAYMENT METHOD</div>
            {payments && payments.length > 0 ? (
              payments.map((p) => (
                <div key={p.id} style={{ fontSize: 11, color: BRAND_COLORS.printSecondary, marginBottom: 4 }}>
                  {p.method} — {Number(p.amount).toLocaleString("fr-FR")} CDF {p.reference ? `(${p.reference})` : ""}
                </div>
              ))
            ) : (
              <div style={{ fontSize: 11, color: BRAND_COLORS.printMuted }}>Cash / Carte / Virement</div>
            )}
          </div>
        </div>
        <div style={{ width: 320 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
            <div style={{ fontSize: 12 }}>Subtotal</div>
            <div style={{ fontWeight: 700 }}>{(visitItems ? visitTotalAmount ?? totalAmount : totalAmount).toLocaleString("fr-FR")} CDF</div>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
            <div style={{ fontSize: 12 }}>Tax</div>
            <div style={{ fontWeight: 700 }}>0 CDF</div>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", background: BRAND_COLORS.printTotal, padding: "10px", borderRadius: 6 }}>
            <div style={{ fontSize: 14, fontWeight: 800 }}>TOTAL À PAYER</div>
            <div style={{ fontSize: 16, fontWeight: 900 }}>{(visitItems ? visitTotalAmount ?? totalAmount : totalAmount).toLocaleString("fr-FR")} CDF</div>
          </div>
        </div>
      </div>

      {/* Remarks */}
      {remarks && (
        <div style={{ marginBottom: "10mm", fontSize: "10px", borderTop: `1px solid ${BRAND_COLORS.printRule}`, paddingTop: "5mm" }}>
          <strong>Remarques:</strong>
          <p style={{ margin: "2mm 0", whiteSpace: "pre-wrap" }}>{remarks}</p>
        </div>
      )}

      {fiscal?.mention && (
        <div style={{ marginBottom: "6mm", fontSize: "10px", border: `1px solid ${BRAND_COLORS.printRule}`, padding: "3mm" }}>
          <strong>{fiscal.mention}</strong>
          {fiscal.normalization && (
            <p style={{ margin: "2mm 0 0" }}>
              Code DEF/DGI : {fiscal.normalization.defCode} · Compteurs : {fiscal.normalization.defCounters} · DEF : {fiscal.normalization.defNim} · {new Date(fiscal.normalization.defDateTime).toLocaleString("fr-FR")}
              {fiscal.normalization.buyerNif ? ` · NIF acheteur : ${fiscal.normalization.buyerNif}` : ""}{fiscal.nif ? ` · NIF vendeur : ${fiscal.nif}` : ""}
            </p>
          )}
        </div>
      )}

      {/* Footer */}
      <div style={{ marginTop: "15mm", textAlign: "center", fontSize: "10px", color: BRAND_COLORS.printFooter, borderTop: `1px solid ${BRAND_COLORS.printRule}`, paddingTop: "5mm" }}>
        <p style={{ margin: "0" }}>{resolvedBranding.documentFooter || "Merci de votre confiance. Document officiel généré par Aulia Care."}</p>
        <p style={{ margin: "2mm 0" }}>{clinicDisplayName} — Tous droits réservés</p>
        <p style={{ margin: "2mm 0", color: BRAND_COLORS.printFaint }}>Facture n° {displayInvoiceId}</p>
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
