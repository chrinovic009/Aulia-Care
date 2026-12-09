import { API_CONFIG, apiFetch } from "../config/api";
import { sendOrQueue } from "../offline/offlineQueue";

export type NursePatient = {
  id: string;
  firstName: string;
  lastName: string;
  middleName?: string | null;
  gender?: string | null;
  dateOfBirth?: string | null;
  phone?: string | null;
  email?: string | null;
  workflowStatus: "EN_ATTENTE_INFIRMERIE" | string;
  priority?: string | null;
  arrivalAt?: string | null;
  createdAt: string;
  service?: string | null;
  serviceId?: string | null;
  receptionist?: string | null;
  vitals: {
    temperature?: string | null;
    bloodPressure?: string | null;
    spo2?: string | null;
    heartRate?: string | null;
    respiratoryRate?: string | null;
    weight?: string | null;
    height?: string | null;
    chestCircumference?: string | null;
    armCircumference?: string | null;
  };
  lastVitalRecordedAt?: string | null;
};

export type RecordVitalSignsPayload = {
  temperature?: string;
  bloodPressure?: string;
  spo2?: string;
  heartRate?: string;
  respiratoryRate?: string;
  weight?: string;
  height?: string;
  chestCircumference?: string;
  armCircumference?: string;
  notes?: string;
  physicianId?: string;
};

export type NurseOrientationHistoryItem = {
  id: string;
  patientId: string;
  patientName: string | null;
  service?: string | null;
  physicianId?: string | null;
  physicianName?: string | null;
  nurseName?: string | null;
  eventDate: string;
  notes?: string | null;
};

export const fetchPatientsAwaitingVitals = async (): Promise<NursePatient[]> => {
  return apiFetch<NursePatient[]>(API_CONFIG.NURSE.AWAITING_VITALS);
};

export const fetchNurseOrientationHistory = async (
  period: 'today' | 'yesterday' | 'week' | 'all' = 'today',
): Promise<NurseOrientationHistoryItem[]> => {
  return apiFetch<NurseOrientationHistoryItem[]>(`${API_CONFIG.NURSE.ORIENTATION_HISTORY}?period=${period}`);
};

export const recordPatientVitalSigns = async (
  patientId: string,
  payload: RecordVitalSignsPayload,
  label?: string,
) => {
  // Critical entry: kept on the device if the network is down, with the time it was measured.
  return sendOrQueue(label ?? "Signes vitaux", API_CONFIG.NURSE.RECORD_VITAL_SIGNS(patientId), {
    method: "POST",
    body: JSON.stringify({ ...payload, measuredAt: (payload as { measuredAt?: string }).measuredAt ?? new Date().toISOString() }),
  });
};

export const reportPatientDeath = (patientId: string, payload: { occurredAt?: string; notes?: string }) =>
  apiFetch(`/patients/${patientId}/death-report`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const fetchNurseHospitalizations = async () => {
  return apiFetch("/hospitalizations/nurse/followed");
};

export const fetchNurseRounds = async () => {
  return apiFetch<NursingCareTask[]>("/hospitalizations/nurse/rounds");
};

export type NursingCareTaskStatus = "PENDING" | "COMPLETED" | "MISSED" | "ESCALATED" | "CANCELLED" | "OVERDUE";

export type NursingCareTask = {
  id: string;
  hospitalizationId: string;
  patientId: string;
  scheduledAt: string;
  patient: string;
  room: string;
  bed?: string | null;
  title: string;
  instructions?: string | null;
  priority: "HIGH" | "NORMAL";
  status: NursingCareTaskStatus;
  completedAt?: string | null;
  escalationReason?: string | null;
  updatedAt: string;
  service?: string | null;
  access?: { canWrite: boolean; mode: string; reason: string };
  /** A round of a recurring schedule (care plan, watch, reassessment) rather than a one-time care. */
  origin?: "round";
  scheduleId?: string;
  dueAt?: string;
  /** Gesture of the nursing catalogue to record for this round. */
  act?: { service: string; code: string } | null;
};

// Critical bedside entries: kept on the device when the network is down, with the time they were made.
export const updateNurseCareTask = async (
  taskId: string,
  payload: { status: "COMPLETED" | "MISSED" | "ESCALATED"; observation?: string; escalationReason?: string },
) => sendOrQueue<NursingCareTask>("Soin infirmier", `/hospitalizations/nurse/care-tasks/${taskId}`, {
  method: "PATCH",
  body: JSON.stringify({ ...payload, performedAt: new Date().toISOString() }),
});

export const recordNurseRound = async (hospitalizationId: string, payload: Record<string, unknown>) => {
  return sendOrQueue("Observation infirmière", `/hospitalizations/${hospitalizationId}/nurse-rounds`, {
    method: "POST",
    body: JSON.stringify({ ...payload, performedAt: new Date().toISOString() }),
  });
};

export const recordNurseObservation = async (hospitalizationId: string, observation: string) =>
  recordNurseRound(hospitalizationId, { action: "observation", observation });

export const fetchNurseHospitalizationById = async (id: string) => {
  return apiFetch(API_CONFIG.HOSPITALIZATIONS.GET_BY_ID(id));
};

export const updateNurseHospitalization = async (id: string, payload: Record<string, unknown>) => {
  return apiFetch(API_CONFIG.HOSPITALIZATIONS.UPDATE(id), {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
};

export const isUrgentPatient = (patient: NursePatient): boolean => {
  const priority = (patient.priority || "").toLowerCase();
  return ["urgent", "urgence", "high", "haute", "critical", "critique", "prioritaire"].includes(priority);
};

export const formatPatientName = (patient: NursePatient): string => {
  return [patient.firstName, patient.middleName, patient.lastName].filter(Boolean).join(" ");
};
