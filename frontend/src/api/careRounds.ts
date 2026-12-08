import { apiFetch } from "../config/api";
import type { NursingServiceCode } from "./nursing";

export type RoundRecord = { dueAt: string; status: "DONE" | "PROBLEM" | "MISSED"; note: string | null; performedAt: string; by: string };

/** A recurring round (care plan of a stay, nurse's watch, emergency reassessment). */
export type CareSchedule = {
  id: string;
  patientId: string;
  patientName: string;
  hospitalizationId: string | null;
  service: NursingServiceCode | null;
  actService: NursingServiceCode | null;
  actCode: string | null;
  title: string;
  instructions: string | null;
  intervalMinutes: number;
  startsAt: string;
  endsAt: string | null;
  source: "PHYSICIAN" | "NURSE" | "TRIAGE";
  stoppedAt: string | null;
  stopReason: string | null;
  active: boolean;
  nextDueAt: string | null;
  late: number;
  records: RoundRecord[];
};

export type StayBilling = {
  room: { number: string; name: string | null; bed: string | null } | null;
  dailyRate: number | null;
  open: boolean;
  nightsSoFar: number;
  unbilledNights: number;
  unbilledAmount: number | null;
  billedNights: number;
  billedAmount: number;
  charges: Array<{ id: string; kind: "INTERIM" | "FINAL"; fromAt: string; toAt: string; nights: number; dailyRate: number; amount: number; roomLabel: string | null; invoiceStatus: string | null; balanceDue: number | null }>;
};

export const ROUND_INTERVALS: Array<[number, string]> = [
  [15, "15 min"], [30, "30 min"], [60, "1 h"], [120, "2 h"], [180, "3 h"], [240, "4 h"], [360, "6 h"], [480, "8 h"], [720, "12 h"], [1440, "24 h"],
];
export const intervalLabel = (minutes: number) => ROUND_INTERVALS.find(([value]) => value === minutes)?.[1] ?? `${minutes} min`;

const json = (body: unknown) => ({ body: JSON.stringify(body) });

export const fetchStayPlan = (stayId: string) => apiFetch<CareSchedule[]>(`/care-rounds/stays/${encodeURIComponent(stayId)}`);
export const createStaySchedule = (stayId: string, payload: { title: string; instructions?: string; intervalMinutes: number; startsAt?: string; endsAt?: string }) =>
  apiFetch<CareSchedule>(`/care-rounds/stays/${encodeURIComponent(stayId)}`, { method: "POST", ...json(payload) });
export const stopSchedule = (id: string, reason?: string) => apiFetch(`/care-rounds/${encodeURIComponent(id)}/stop`, { method: "PATCH", ...json({ reason }) });
export const fetchWatches = (service: NursingServiceCode) => apiFetch<CareSchedule[]>(`/care-rounds/watches?service=${encodeURIComponent(service)}`);
export const startWatch = (payload: { patientId: string; service: NursingServiceCode; actCode: string; intervalMinutes?: number }) =>
  apiFetch<CareSchedule>("/care-rounds/watches", { method: "POST", ...json(payload) });
export const fetchMyServiceRounds = () => apiFetch<unknown[]>("/care-rounds/me");
export const recordRound = (scheduleId: string, payload: { dueAt: string; status: "DONE" | "PROBLEM" | "MISSED"; note?: string; escalate?: boolean }) =>
  apiFetch(`/care-rounds/${encodeURIComponent(scheduleId)}/records`, { method: "POST", ...json(payload) });

export const createCareTask = (stayId: string, payload: { title: string; instructions?: string; dueAt: string }) =>
  apiFetch(`/hospitalizations/${encodeURIComponent(stayId)}/care-tasks`, { method: "POST", ...json(payload) });
export const fetchStayBilling = (stayId: string) => apiFetch<StayBilling>(`/hospitalizations/${encodeURIComponent(stayId)}/billing`);
export const dischargeStay = (stayId: string, dischargeReason: string) =>
  apiFetch(`/hospitalizations/${encodeURIComponent(stayId)}`, { method: "PATCH", ...json({ status: "DISCHARGED", dischargeReason }) });

/** Gestures a nurse may put on a recurring watch, with their usual rhythm (same list as the server). */
export const WATCHABLE_ACTS: Record<string, number> = {
  LABOR_WATCH: 30, POSTPARTUM: 30, POSTOP_WATCH: 60, RECOVERY_WATCH: 15, MONITORING: 60, GLASGOW: 60,
  FLUID_BALANCE: 240, INCUBATOR: 180, GLYCEMIA: 360, PAIN: 240, DEHYDRATION: 120, PEDIATRIC_VITALS: 240, TRIAGE: 30,
};

export const money = (value: number | null | undefined) => (value === null || value === undefined ? "—" : `${new Intl.NumberFormat("fr-FR").format(value)} CDF`);
