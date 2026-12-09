import { apiFetch } from "../config/api";

const json = (body: unknown) => ({ body: JSON.stringify(body) });

export type ProgressNote = {
  id: string; kind: string; kindLabel: string; evolution: string | null; examination: string | null; assessment: string; plan: string;
  correctsId: string | null; writtenAt: string; intact: boolean; author: { displayName: string; primaryRole: string | null; specialty: string | null } | null;
};
export type DischargeMode = { mode: string; label: string; missing: string[] };
export type Readiness = { spo2Scale2: boolean; signedDocuments: string[]; modes: DischargeMode[] };
export type VisitDue = {
  id: string; admittedAt: string; bedNumber: string | null; admissionReason: string; lastNoteAt: string | null; dayOfStay: number; due: boolean;
  patient: { id: string; firstName: string; lastName: string }; ServiceUnit: { name: string } | null;
};

export const NOTE_KINDS: Record<string, string> = { VISITE: "Visite quotidienne", GARDE: "Note de garde", AVIS_SPECIALISTE: "Avis spécialisé", ADDENDUM: "Addendum (correction)" };

export const fetchNotes = (stayId: string) => apiFetch<ProgressNote[]>(`/inpatient-care/stays/${encodeURIComponent(stayId)}/notes`);
export const writeNote = (stayId: string, note: { kind: string; evolution?: string; examination?: string; assessment: string; plan: string; correctsId?: string }) =>
  apiFetch<ProgressNote>(`/inpatient-care/stays/${encodeURIComponent(stayId)}/notes`, { method: "POST", ...json(note) });
export const fetchReadiness = (stayId: string) => apiFetch<Readiness>(`/inpatient-care/stays/${encodeURIComponent(stayId)}/discharge-readiness`);
export const fetchVisitsDue = () => apiFetch<VisitDue[]>("/inpatient-care/visits-due");
export const dischargeWithMode = (stayId: string, input: { dischargeReason: string; dischargeMode: string; noDischargeTreatment?: boolean }) =>
  apiFetch(`/hospitalizations/${encodeURIComponent(stayId)}`, { method: "PATCH", ...json({ status: "DISCHARGED", ...input }) });
export const setScale2 = (stayId: string, enabled: boolean) => apiFetch(`/early-warning/stays/${encodeURIComponent(stayId)}/scale2`, { method: "POST", ...json({ enabled }) });
