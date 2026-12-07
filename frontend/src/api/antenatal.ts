import { apiFetch } from "../config/api";
import type { ActValue } from "./nursing";

export type CpnSlot = { key: string; label: string; fromWeek: number; toWeek: number; target: string };
export type AntenatalVisitStatus = "PLANNED" | "WAITING" | "DONE" | "MISSED";

export type AntenatalVisit = {
  id: string;
  number: number;
  slot: { key: string; label: string; target: string } | null;
  windowStart: string;
  windowEnd: string;
  status: AntenatalVisitStatus;
  arrivedAt: string | null;
  completedAt: string | null;
  gestationalWeeks: number | null;
  dangerSigns: string[];
  referred: boolean;
  nurse: string | null;
  values: Record<string, ActValue> | null;
  alertReasons: string[];
};

export type AntenatalCare = {
  id: string;
  status: "ACTIVE" | "DELIVERED" | "CLOSED";
  patient: { id: string; name: string | null; age: number | null; phone: string | null };
  lastMenstrualPeriod: string;
  expectedDeliveryDate: string;
  weeks: number;
  gravida: number | null;
  parity: number | null;
  calendar: CpnSlot[];
  visits: AntenatalVisit[];
  waitingVisitId: string | null;
  recommendations: string[];
};

export type AntenatalWoman = {
  id: string;
  name: string | null;
  age: number | null;
  phone: string | null;
  care: { id: string; weeks: number; expectedDeliveryDate: string; visitsDone: number; waiting: boolean } | null;
};

export type AntenatalQueue = {
  waiting: Array<{ visitId: string; careId: string; number: number; arrivedAt: string | null; patient: { id: string; name: string | null; age: number | null }; weeks: number; expectedDeliveryDate: string }>;
  missed: Array<{ visitId: string; careId: string; number: number; windowEnd: string; patient: { id: string; name: string | null; phone: string | null } }>;
};

export const fetchAntenatalWomen = (search = "") =>
  apiFetch<AntenatalWoman[]>(`/antenatal/women${search.trim() ? `?search=${encodeURIComponent(search.trim())}` : ""}`);

export const fetchMaternityStaffing = () => apiFetch<{ onDuty: number; available: boolean }>("/antenatal/maternity-staffing");

export const openAntenatalCare = (payload: { patientId: string; lastMenstrualPeriod?: string; gestationalWeeks?: number; gravida?: number; parity?: number }) =>
  apiFetch<AntenatalCare>("/antenatal/cares", { method: "POST", body: JSON.stringify(payload) });

export const fetchAntenatalCare = (id: string) => apiFetch<AntenatalCare>(`/antenatal/cares/${encodeURIComponent(id)}`);

export const recordAntenatalArrival = (id: string) => apiFetch<AntenatalCare>(`/antenatal/cares/${encodeURIComponent(id)}/arrival`, { method: "POST", body: "{}" });

export const closeAntenatalCare = (id: string, reason: "DELIVERED" | "CLOSED") =>
  apiFetch<AntenatalCare>(`/antenatal/cares/${encodeURIComponent(id)}/close`, { method: "POST", body: JSON.stringify({ reason }) });

export const fetchAntenatalQueue = () => apiFetch<AntenatalQueue>("/antenatal/queue");

export const completeAntenatalVisit = (visitId: string, values: Record<string, ActValue>) =>
  apiFetch<{ dangerSigns: string[]; referred: boolean; care: AntenatalCare }>(`/antenatal/visits/${encodeURIComponent(visitId)}/complete`, { method: "POST", body: JSON.stringify({ values }) });

export const formatShortDate = (value?: string | null) =>
  value ? new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", year: "numeric" }).format(new Date(value)) : "—";

export const VISIT_STATUS: Record<AntenatalVisitStatus, { label: string; tone: string }> = {
  PLANNED: { label: "Prévue", tone: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200" },
  WAITING: { label: "En attente à la maternité", tone: "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-200" },
  DONE: { label: "Réalisée", tone: "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-200" },
  MISSED: { label: "Manquée", tone: "bg-rose-100 text-rose-800 dark:bg-rose-500/15 dark:text-rose-200" },
};
