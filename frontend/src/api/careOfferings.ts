import { apiFetch } from "../config/api";
import type { AntenatalBillingMode } from "./antenatal";
import { appLocale } from "../i18n";

/** A service of a unit, at any depth (unit › service › sub-service › act). */
export type OfferingNode = {
  id: string;
  parentId: string | null;
  name: string;
  code: string | null;
  description: string | null;
  /** Null: without tariff (a grouping, or a service not billed on its own). */
  price: number | null;
  active: boolean;
  position: number;
  depth: number;
  path: string[];
  billable: boolean;
  children: OfferingNode[];
};

export type OfferingUnit = {
  id: string;
  name: string;
  active: boolean;
  department: { id: string; name: string; type: string };
  offerings: number;
  responsables: Array<{ id: string; name: string | null; role: string | null }>;
  canManage: boolean;
};

export type OfferingUnits = { isManager: boolean; canBill: boolean; units: OfferingUnit[] };
export type OfferingTree = { unit: { id: string; name: string; department: { id: string; name: string; type: string } }; canManage: boolean; maxDepth: number; items: OfferingNode[] };
export type OfferingPrice = { id: string; amount: number | null; startsAt: string; endsAt: string | null; setBy: string | null };
export type CatalogueItem = { id: string; code: string | null; name: string; path: string[]; label: string; price: number; unit: { id: string; name: string; department: string } };
export type BillResult = { invoiceId: string; status: string; total: number; lines: Array<{ offeringId: string; label: string; quantity: number; unitPrice: number; total: number }> };
export type ConsultationTariffs = {
  general: { price: number | null; since: string | null };
  special: { price: number | null; since: string | null };
  antenatal: { mode: AntenatalBillingMode; amount: number; updatedAt: string | null };
  /** Returning patients: fiche still valid N days, and/or a lower price (null: not used). */
  fiche: { validityDays: number | null; returningDiscountPercent: number | null };
};
export type OfferingDraft = { name: string; code?: string; description?: string; price?: number | null };

const json = (body: unknown) => ({ body: JSON.stringify(body) });

export const fetchOfferingUnits = () => apiFetch<OfferingUnits>("/care-offerings/units");
export const fetchOfferingTree = (unitId: string) => apiFetch<OfferingTree>(`/care-offerings/units/${encodeURIComponent(unitId)}/tree`);
export const createOffering = (unitId: string, draft: OfferingDraft & { parentId?: string | null }) =>
  apiFetch<OfferingNode>(`/care-offerings/units/${encodeURIComponent(unitId)}/items`, { method: "POST", ...json(draft) });
export const updateOffering = (id: string, patch: Partial<OfferingDraft> & { active?: boolean }) =>
  apiFetch<OfferingNode>(`/care-offerings/items/${encodeURIComponent(id)}`, { method: "PATCH", ...json(patch) });
export const fetchOfferingPrices = (id: string) => apiFetch<OfferingPrice[]>(`/care-offerings/items/${encodeURIComponent(id)}/prices`);
export const fetchResponsableCandidates = () => apiFetch<Array<{ id: string; name: string | null; role: string | null }>>("/care-offerings/candidates");
export const setUnitResponsables = (unitId: string, userIds: string[]) =>
  apiFetch<OfferingUnit | null>(`/care-offerings/units/${encodeURIComponent(unitId)}/responsables`, { method: "PUT", ...json({ userIds }) });
export const fetchBillingCatalogue = (search = "") =>
  apiFetch<CatalogueItem[]>(`/care-offerings/catalogue${search.trim() ? `?search=${encodeURIComponent(search.trim())}` : ""}`);
export const billOfferings = (payload: { patientId: string; items: Array<{ offeringId: string; quantity: number }>; note?: string }) =>
  apiFetch<BillResult>("/care-offerings/invoices", { method: "POST", ...json(payload) });
export const fetchConsultationTariffs = () => apiFetch<ConsultationTariffs>("/care-offerings/consultation-tariffs");
export const saveConsultationTariffs = (payload: { general?: number | null; special?: number | null; antenatal?: { mode: AntenatalBillingMode; amount?: number | null }; fiche?: { validityDays: number | null; returningDiscountPercent: number | null } }) =>
  apiFetch<ConsultationTariffs>("/care-offerings/consultation-tariffs", { method: "PUT", ...json(payload) });

export const money = (value: number | null | undefined) => (value === null || value === undefined ? "Sans tarif" : `${new Intl.NumberFormat(appLocale()).format(value)} CDF`);
export type BillingPatient = { id: string; name: string; gender: string; dateOfBirth: string | null; phone: string | null };
export const searchBillingPatients = (search: string) => apiFetch<BillingPatient[]>(`/care-offerings/patients?search=${encodeURIComponent(search.trim())}`);
