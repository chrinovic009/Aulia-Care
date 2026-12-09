import { apiFetch } from "../config/api";

export type PhysicianAppointment = {
  id: string;
  scheduledAt: string;
  durationMinutes: number;
  reason: string | null;
  status: "SCHEDULED" | "CONFIRMED" | "CHECKED_IN" | "COMPLETED" | "CANCELLED" | "NO_SHOW";
  statusReason: string | null;
  patient: { id: string; firstName: string; middleName: string | null; lastName: string; phone: string | null };
};

export const fetchMyAppointments = () => apiFetch<PhysicianAppointment[]>("/appointments/physician/mine");
export const bookAppointment = (payload: { patientId: string; scheduledAt: string; durationMinutes: number; reason?: string }) =>
  apiFetch<PhysicianAppointment>("/appointments/physician", { method: "POST", body: JSON.stringify(payload) });
export const cancelMyAppointment = (id: string, reason?: string) =>
  apiFetch<PhysicianAppointment>(`/appointments/physician/${encodeURIComponent(id)}/cancel`, { method: "PATCH", body: JSON.stringify({ reason }) });
