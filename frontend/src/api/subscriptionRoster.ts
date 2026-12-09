import { apiFetch } from "../config/api";
import { appLocale } from "../i18n";

export type RosterEmployee = {
  lastName: string;
  firstName: string;
  middleName?: string | null;
  policyNumber: string;
  gender?: string | null;
  dateOfBirth?: string | null;
  phone?: string | null;
  profession?: string | null;
  employeeNumber?: string | null;
};

export type RosterPreview = {
  added: RosterEmployee[];
  returning: Array<RosterEmployee & { id: string }>;
  unchanged: Array<RosterEmployee & { id: string }>;
  removed: Array<{ id: string; policyNumber: string; firstName: string; lastName: string; middleName: string | null; patientId: string | null }>;
  duplicates: string[];
  period: string;
  lastPeriod: string | null;
  lastUpdatedAt: string | null;
};

const base = (companyId: string) => `/subscriptions/companies/${encodeURIComponent(companyId)}/roster`;

export const extractRosterPdf = (companyId: string, file: File) => {
  const body = new FormData();
  body.append("file", file);
  return apiFetch<{ employees: RosterEmployee[]; warnings: string[] }>(`${base(companyId)}/extract`, { method: "POST", body }, 60_000);
};
export const previewRoster = (companyId: string, employees: RosterEmployee[]) =>
  apiFetch<RosterPreview>(`${base(companyId)}/preview`, { method: "POST", body: JSON.stringify({ employees }) }, 30_000);
export const applyRoster = (companyId: string, employees: RosterEmployee[], period: string) =>
  apiFetch<{ period: string; added: number; returning: number; unchanged: number; removed: number }>(`${base(companyId)}/apply`, { method: "POST", body: JSON.stringify({ employees, period }) }, 60_000);

/** "2026-12" → "décembre 2026" */
export const monthLabel = (period: string | null | undefined) => {
  if (!period) return "aucune";
  const [year, month] = period.split("-").map(Number);
  return new Date(year, month - 1, 1).toLocaleDateString(appLocale(), { month: "long", year: "numeric" });
};
