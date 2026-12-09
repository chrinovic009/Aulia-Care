import type { Prisma } from '@prisma/client';
import { activeServices, type AssignmentRow } from './nursing-assignment';
import type { NursingServiceCode } from './nursing-catalogue';

/**
 * Which nurses receive a patient sent by the reception, as in a hospital:
 * - priority « Urgence » → the emergency nurses only;
 * - CPN (antenatal) → the maternity nurses, through their own antenatal queue;
 * - everything else → the general nurses (wards, outpatients…).
 * Safety net: when no emergency nurse is assigned in the establishment, the
 * general nurses also see the urgent patients (flagged), so nobody waits unseen.
 */
const URGENT_WORDS = ['urgence', 'urgent', 'critical', 'critique', 'stat'];
export const isUrgentPriority = (priority?: string | null) =>
  URGENT_WORDS.includes(String(priority ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase());
export const URGENT_PRIORITY_VALUES = ['Urgence', 'URGENCE', 'urgence', 'Urgent', 'URGENT', 'CRITICAL', 'Critique', 'STAT'];

const MANAGEMENT: NursingServiceCode[] = ['HEAD_NURSE', 'NURSING_DIRECTOR'];

export function arrivalQueues(codes: NursingServiceCode[], emergencyStaffed: boolean): { urgent: boolean; general: boolean } {
  if (!codes.length || codes.includes('NURSING_DIRECTOR')) return { urgent: true, general: true };
  const urgent = codes.includes('EMERGENCY');
  const general = codes.some((code) => code !== 'EMERGENCY' && code !== 'MATERNITY' && !MANAGEMENT.includes(code));
  return { urgent: urgent || (general && !emergencyStaffed), general };
}

type Reader = {
  nurseAssignment: {
    findUnique(args: { where: { userId: string }; select: Record<string, true> }): Promise<AssignmentRow | null>;
    count(args: { where: Record<string, unknown> }): Promise<number>;
  };
};

/** Filter on the patients waiting for the nursing station, for this nurse. */
export async function arrivalFilterFor(db: Reader, actor: { id: string; clinicId: string; primaryRole?: string | null }, now = new Date()): Promise<Prisma.PatientWhereInput> {
  if (actor.primaryRole !== 'NURSE') return {};
  const assignment = await db.nurseAssignment.findUnique({ where: { userId: actor.id }, select: { primaryService: true, reinforcementService: true, reinforcementUntil: true, supervisedService: true } });
  const codes = activeServices(assignment, now).map((item) => item.code);
  const emergencyStaffed = (await db.nurseAssignment.count({ where: { clinicId: actor.clinicId, primaryService: 'EMERGENCY', user: { status: 'ACTIVE', deletedAt: null } } })) > 0;
  const { urgent, general } = arrivalQueues(codes, emergencyStaffed);
  if (urgent && general) return {};
  if (urgent) return { priority: { in: URGENT_PRIORITY_VALUES } };
  if (general) return { OR: [{ priority: null }, { priority: { notIn: URGENT_PRIORITY_VALUES } }] };
  return { id: { in: [] } };
}
