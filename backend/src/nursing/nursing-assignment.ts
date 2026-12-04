import type { NursingServiceCode } from './nursing-catalogue';

export type ServiceOrigin = 'PRIMARY' | 'REINFORCEMENT' | 'SUPERVISED';
export type ActiveService = { code: NursingServiceCode; origin: ServiceOrigin; until: Date | null };

export type AssignmentRow = {
  primaryService: NursingServiceCode;
  reinforcementService: NursingServiceCode | null;
  reinforcementUntil: Date | null;
  supervisedService: NursingServiceCode | null;
};

/**
 * Services of a nurse that are active now: the main service, a reinforcement
 * until its end date, and for a head nurse the service he or she leads.
 */
export function activeServices(assignment: AssignmentRow | null, now = new Date()): ActiveService[] {
  if (!assignment) return [];
  const list: ActiveService[] = [{ code: assignment.primaryService, origin: 'PRIMARY', until: null }];
  const reinforcementActive = assignment.reinforcementService && assignment.reinforcementUntil && assignment.reinforcementUntil.getTime() > now.getTime();
  if (reinforcementActive && !list.some((item) => item.code === assignment.reinforcementService)) {
    list.push({ code: assignment.reinforcementService as NursingServiceCode, origin: 'REINFORCEMENT', until: assignment.reinforcementUntil });
  }
  if (assignment.primaryService === 'HEAD_NURSE' && assignment.supervisedService && !list.some((item) => item.code === assignment.supervisedService)) {
    list.push({ code: assignment.supervisedService, origin: 'SUPERVISED', until: null });
  }
  return list;
}

