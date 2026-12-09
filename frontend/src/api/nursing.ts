import { apiFetch } from "../config/api";

/* Mirrors backend/src/nursing/nursing-catalogue.ts: the server sends the
   catalogue, the application builds its forms from it. */

export type NursingFamilyCode = "HOSPITALIZATION" | "CRITICAL_CARE" | "TECHNICAL" | "OUTPATIENT_CARE" | "MANAGEMENT";
export type NursingServiceCode =
  | "INTERNAL_MEDICINE" | "SURGICAL_WARD" | "PEDIATRICS" | "NEONATOLOGY" | "GYNECOLOGY" | "MATERNITY"
  | "EMERGENCY" | "INTENSIVE_CARE" | "OPERATING_ROOM" | "RECOVERY_ROOM"
  | "DIALYSIS" | "ONCOLOGY" | "PSYCHIATRY"
  | "OUTPATIENT" | "PUBLIC_HEALTH" | "INFECTION_CONTROL"
  | "HEAD_NURSE" | "NURSING_DIRECTOR";

export type FieldOption = { value: string; label: string; alert?: boolean };
type FieldBase = { key: string; label: string; required?: boolean; help?: string };
export type ActField =
  | (FieldBase & { type: "number"; unit?: string; min: number; max: number; step?: number; alertBelow?: number; alertAbove?: number })
  | (FieldBase & { type: "select"; options: FieldOption[] })
  | (FieldBase & { type: "checklist"; items: FieldOption[]; requireAll?: boolean })
  | (FieldBase & { type: "text" | "textarea"; maxLength: number })
  | (FieldBase & { type: "boolean"; alertWhen?: boolean })
  | (FieldBase & { type: "date" | "time" });

export type ActCompute = {
  key: string;
  label: string;
  unit?: string;
  plus?: string[];
  minus?: string[];
  percent?: { numerator: string; denominator: string };
  alertBelow?: number;
  alertAbove?: number;
  alertLabel?: string;
};

export type ActDefinition = {
  code: string;
  label: string;
  icon: string;
  description: string;
  subject: "patient" | "unit" | "staff";
  fields: ActField[];
  compute?: ActCompute;
  /** Recorded through its own pathway (the CPN opened by the reception). */
  flow?: "antenatal";
};

export type NursingServiceDefinition = {
  code: NursingServiceCode;
  family: NursingFamilyCode;
  label: string;
  icon: string;
  description: string;
  competencies: string[];
  acts: ActDefinition[];
};

export type NursingFamily = { code: NursingFamilyCode; label: string; description: string; tone: string };
export type NursingCatalogue = { families: NursingFamily[]; services: NursingServiceDefinition[] };

export type ServiceOrigin = "PRIMARY" | "REINFORCEMENT" | "SUPERVISED";
export type ActiveService = { code: NursingServiceCode; origin: ServiceOrigin; until: string | null; label?: string; family?: NursingFamilyCode };

export type NurseAssignment = {
  primaryService: NursingServiceCode;
  reinforcementService: NursingServiceCode | null;
  reinforcementUntil: string | null;
  supervisedService: NursingServiceCode | null;
  updatedAt?: string;
  reinforcementActive?: boolean;
};

export type ActValue = string | number | boolean | string[];

export type NursingActView = {
  id: string;
  service: NursingServiceCode;
  serviceLabel: string;
  actCode: string;
  actLabel: string;
  values: Record<string, ActValue>;
  computed: number | null;
  alert: boolean;
  alertReasons: string[];
  performedAt: string;
  patient: { id: string; name: string | null } | null;
  subject: { id: string; name: string | null } | null;
  author: { id: string; name: string | null };
  mine: boolean;
  /** NEWS2 computed from a vital-signs act of an inpatient (absent otherwise). */
  earlyWarning?: EarlyWarningOutcome | null;
};

export type EarlyWarningOutcome =
  | { computed: true; id: string; score: number | null; risk: string; riskLabel: string; response: string; missing: string[]; escalate: boolean; nextObservationDue: string }
  | { computed: false; reason: string };

export type NurseWorkspace = {
  assignment: NurseAssignment | null;
  services: ActiveService[];
  stats: {
    myActsToday: number;
    serviceActsToday: number;
    alertsToday: number;
    hospitalized: number;
    waitingForNurse: number;
    byService: Array<{ service: NursingServiceCode; count: number }>;
  };
  recent: NursingActView[];
};

export type NursingPatient = {
  id: string;
  name: string | null;
  gender: string | null;
  age: number | null;
  workflowStatus: string;
  hospitalized: boolean;
  hospitalizationId: string | null;
  bed: string | null;
  admittedAt: string | null;
  reason: string | null;
};

export type TeamMember = {
  id: string;
  name: string;
  photo: string | null;
  assignment: NurseAssignment | null;
  services: ActiveService[];
};

export type AssignmentPayload = {
  primaryService: NursingServiceCode | null;
  reinforcementService?: NursingServiceCode | null;
  reinforcementUntil?: string | null;
  supervisedService?: NursingServiceCode | null;
};

let catalogueCache: Promise<NursingCatalogue> | null = null;

/** The catalogue changes only with a new version of the application: fetched once. */
export const fetchNursingCatalogue = () => {
  catalogueCache ??= apiFetch<NursingCatalogue>("/nursing/catalogue").catch((error) => {
    catalogueCache = null;
    throw error;
  });
  return catalogueCache;
};

export const fetchNurseWorkspace = () => apiFetch<NurseWorkspace>("/nursing/me");

export const fetchNursingPatients = (search = "") =>
  apiFetch<NursingPatient[]>(`/nursing/patients${search.trim() ? `?search=${encodeURIComponent(search.trim())}` : ""}`);

export const fetchNursingTeam = () => apiFetch<TeamMember[]>("/nursing/team");

export const fetchNursingActs = (query: { service?: string; actCode?: string; patientId?: string; limit?: number; before?: string }) => {
  const params = new URLSearchParams();
  Object.entries(query).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") params.set(key, String(value));
  });
  const suffix = params.toString();
  return apiFetch<NursingActView[]>(`/nursing/acts${suffix ? `?${suffix}` : ""}`);
};

export const recordNursingAct = (payload: {
  service: NursingServiceCode;
  actCode: string;
  patientId?: string;
  subjectUserId?: string;
  performedAt?: string;
  values: Record<string, ActValue>;
}) => apiFetch<NursingActView>("/nursing/acts", { method: "POST", body: JSON.stringify(payload) });

export const fetchNurseAssignments = () => apiFetch<TeamMember[]>("/nursing/assignments");

export const saveNurseAssignment = (userId: string, payload: AssignmentPayload) =>
  apiFetch<{ userId: string; assignment: NurseAssignment | null; services?: ActiveService[] }>(`/nursing/assignments/${encodeURIComponent(userId)}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });

/** Live preview of the score computed by the server (same rule as the catalogue). */
export const computePreview = (compute: ActCompute, values: Record<string, ActValue>): number | null => {
  const num = (key: string) => {
    const raw = values[key];
    const value = typeof raw === "number" ? raw : Number(String(raw ?? "").replace(",", "."));
    return Number.isFinite(value) ? value : 0;
  };
  const filled = (key: string) => values[key] !== undefined && values[key] !== "";
  if (compute.percent) {
    if (!filled(compute.percent.numerator) || !filled(compute.percent.denominator)) return null;
    const denominator = num(compute.percent.denominator);
    return denominator > 0 ? Math.round((num(compute.percent.numerator) / denominator) * 10000) / 100 : null;
  }
  const keys = [...(compute.plus ?? []), ...(compute.minus ?? [])];
  if (!keys.some(filled)) return null;
  const sum = (list?: string[]) => (list ?? []).reduce((total, key) => total + num(key), 0);
  return Math.round((sum(compute.plus) - sum(compute.minus)) * 100) / 100;
};

export const computeAlert = (compute: ActCompute, value: number | null) =>
  value !== null && ((compute.alertBelow !== undefined && value < compute.alertBelow) || (compute.alertAbove !== undefined && value > compute.alertAbove));
