import { apiFetch } from "../config/api";

const send = <T,>(path: string, body: unknown = {}, method = "POST") => apiFetch<T>(path, { method, body: JSON.stringify(body) });
const id = encodeURIComponent;
type Person = { id: string; firstName: string; lastName: string };

/* ---------- Early warning (NEWS2) ---------- */
export type EwsRow = {
  stayId: string; patient: Person & { dateOfBirth?: string | null }; unit: string | null; bed: string | null; scale2: boolean; mine: boolean; overdue: boolean;
  latest: { id: string; score: number | null; risk: string; riskLabel: string; missing: string[]; observedAt: string; nextObservationDue: string | null; escalation: string } | null;
};
export const fetchEwsBoard = () => apiFetch<EwsRow[]>("/early-warning/board");
export const acknowledgeEws = (scoreId: string, response: string) => send(`/early-warning/${id(scoreId)}/acknowledge`, { response });
export const ESCALATION_LABELS: Record<string, string> = { AUCUNE: "—", A_PREVENIR: "Médecin à prévenir", PREVENU: "Médecin prévenu", PRIS_EN_CHARGE: "Pris en charge" };

/* ---------- On-call roster ---------- */
export type OnCallLine = { id: string; name: string; kind: string; roles: string[]; active: boolean };
export type OnCallNow = { line: { id: string; name: string; kind: string; kindLabel: string }; onCall: Array<{ shiftId: string; until: string; name: string; role: string | null; specialty: string | null; phone: string | null }> };
export type OnCallShift = { id: string; lineId: string; userId: string; startsAt: string; endsAt: string; contactPhone: string | null; note: string | null; line: { id: string; name: string; kind: string }; person: { displayName: string; primaryRole: string | null; phone: string | null } | null };
export type Candidate = { id: string; displayName: string; primaryRole: string | null; specialty: string | null; phone: string | null };
export const fetchOnCallReference = () => apiFetch<{ kinds: Record<string, string>; roles: string[] }>("/on-call/reference");
export const fetchOnCallNow = () => apiFetch<OnCallNow[]>("/on-call/now");
export const fetchOnCallLines = () => apiFetch<OnCallLine[]>("/on-call/lines");
export const fetchOnCallPlanning = (from: string, to: string) => apiFetch<OnCallShift[]>(`/on-call/planning?from=${id(from)}&to=${id(to)}`);
export const fetchOnCallGaps = (days = 7) => apiFetch<Array<{ line: { id: string; name: string }; gaps: Array<{ start: string; end: string }> }>>(`/on-call/gaps?days=${days}`);
export const fetchCandidates = (lineId: string) => apiFetch<Candidate[]>(`/on-call/lines/${id(lineId)}/candidates`);
export const createOnCallLine = (body: { name: string; kind: string; roles: string[] }) => send("/on-call/lines", body);
export const setOnCallLineActive = (lineId: string, active: boolean) => send(`/on-call/lines/${id(lineId)}`, { active }, "PATCH");
export const createOnCallShift = (body: { lineId: string; userId: string; startsAt: string; endsAt: string; contactPhone?: string; note?: string }) => send("/on-call/shifts", body);
export const cancelOnCallShift = (shiftId: string, reason: string) => send(`/on-call/shifts/${id(shiftId)}/cancel`, { reason });

/* ---------- Pharmacy flows ---------- */
export type Med = { id: string; name: string; strength: string | null; unit?: string | null };
export type WardStockRow = { medication: Med; lots: Array<{ lotId: string; quantity: number; batchNumber: string | null; expiryDate: string | null }>; usable: number; expired: number; dotation: number | null; toOrder: number | null };
export type Requisition = {
  id: string; number: string; serviceUnitId: string; unitName: string; status: string; note: string | null; requestedAt: string; servedAt: string | null; receivedAt: string | null;
  lines: Array<{ id: string; medicationId: string; requested: number; served: number; refusalReason: string | null; medication: Med | null }>;
};
export type ReturnableDispense = { id: string; dispensedAt: string; patient: Person; lines: Array<{ medication: Med; dispensed: number; unitPrice: string | number; returned: number }> };
export type MedicationReturn = { id: string; number: string; source: string; receivedAt: string; creditAmount: string | number; refundRequestId: string | null; broughtBy: string | null; lines: Array<{ id: string; medicationId: string; quantity: number; condition: string }> };
export type PvReport = {
  id: string; number: string; patient: Person; suspectedDrug: string; reaction: string; onsetAt: string; seriousness: string[]; outcome: string; actionTaken: string; status: string;
  reportedAt: string; transmitBy: string | null; late: boolean; causality: string | null; allergyId: string | null; transmittedAt: string | null; transmissionReference: string | null;
};
export type PvReference = { returnConditions: Record<string, string>; seriousness: Record<string, string>; outcomes: Record<string, string>; actionsTaken: Record<string, string>; causality: Record<string, string>; challenge: Record<string, string> };

const pf = "/pharmacy-flows";
export const REQUISITION_STATUS: Record<string, string> = { DEMANDEE: "Demandée", SERVIE: "Servie", PARTIELLE: "Servie en partie", REFUSEE: "Refusée", RECUE: "Reçue dans le service" };
export const PV_STATUS: Record<string, string> = { DECLAREE: "Déclarée", EVALUEE: "Évaluée", TRANSMISE: "Transmise" };
export const fetchPfReference = () => apiFetch<PvReference>(`${pf}/reference`);
export const fetchWardUnits = () => apiFetch<Array<{ id: string; name: string }>>(`${pf}/units`);
export const searchMedications = (search: string) => apiFetch<Med[]>(`${pf}/medications?search=${id(search)}`);
export const fetchWardStock = (unitId: string) => apiFetch<WardStockRow[]>(`${pf}/wards/${id(unitId)}/stock`);
export const setDotation = (serviceUnitId: string, medicationId: string, dotation: number) => send(`${pf}/wards/dotation`, { serviceUnitId, medicationId, dotation }, "PUT");
export const consumeWardStock = (body: { serviceUnitId: string; medicationId: string; quantity: number; patientId?: string; note?: string }) => send(`${pf}/wards/consume`, body);
export const fetchRequisitions = (serviceUnitId?: string) => apiFetch<Requisition[]>(`${pf}/requisitions${serviceUnitId ? `?serviceUnitId=${id(serviceUnitId)}` : ""}`);
export const requestRequisition = (serviceUnitId: string, lines: Array<{ medicationId: string; quantity: number }>, note?: string) => send(`${pf}/requisitions`, { serviceUnitId, lines, note });
export const serveRequisition = (reqId: string, lines: Array<{ lineId: string; served: number; refusalReason?: string }>) => send(`${pf}/requisitions/${id(reqId)}/serve`, { lines });
export const receiveRequisition = (reqId: string, note?: string) => send(`${pf}/requisitions/${id(reqId)}/receive`, { note });
export const fetchReturns = () => apiFetch<MedicationReturn[]>(`${pf}/returns`);
export const fetchReturnableDispenses = (search: string) => apiFetch<ReturnableDispense[]>(`${pf}/returns/dispenses?search=${id(search)}`);
export const returnFromDispense = (body: { dispenseId: string; lines: Array<{ medicationId: string; quantity: number; condition: string }>; refund: boolean; broughtBy?: string; note?: string }) => send(`${pf}/returns/dispense`, body);
export const returnFromWard = (body: { serviceUnitId: string; lines: Array<{ lotId: string; quantity: number; condition: string }>; broughtBy?: string; note?: string }) => send(`${pf}/returns/ward`, body);
export const fetchReactions = () => apiFetch<PvReport[]>(`${pf}/pharmacovigilance`);
export const declareReaction = (body: Record<string, unknown>) => send(`${pf}/pharmacovigilance`, body);
export const assessReaction = (pvId: string, body: { causality: string; note?: string; recordAllergy?: boolean }) => send(`${pf}/pharmacovigilance/${id(pvId)}/assess`, body);
export const transmitReaction = (pvId: string, reference: string) => send(`${pf}/pharmacovigilance/${id(pvId)}/transmit`, { reference });

/* ---------- Facture normalisée (DGI) ---------- */
export type FiscalSettings = { enabled: boolean; nif: string | null; defNim: string | null; mode: string; rccm: string | null; legalName: string | null; buyerTypes: Record<string, string>; updatedAt: string | null };
export type FiscalPending = { enabled: boolean; invoices: Array<{ id: string; issuedAt: string; totalAmount: string | number; status: string; type: string; patient: Person | null }> };
export type FiscalInvoice = {
  enabled: boolean; nif: string | null; mention: string | null;
  normalization: { defCode: string; defCounters: string; defNim: string; defDateTime: string; qrPayload: string | null; buyerType: string; buyerName: string | null; buyerNif: string | null; totalAmount: string | number } | null;
};
export const fetchFiscalSettings = () => apiFetch<FiscalSettings>("/fiscal/settings");
export const updateFiscalSettings = (body: { enabled: boolean; nif: string; defNim: string }) => send("/fiscal/settings", body, "PUT");
export const fetchFiscalPending = () => apiFetch<FiscalPending>("/fiscal/pending");
export const fetchFiscalInvoice = (invoiceId: string) => apiFetch<FiscalInvoice>(`/fiscal/invoices/${id(invoiceId)}`);
export const normalizeInvoice = (invoiceId: string, body: Record<string, unknown>) => send(`/fiscal/invoices/${id(invoiceId)}/normalize`, body);
