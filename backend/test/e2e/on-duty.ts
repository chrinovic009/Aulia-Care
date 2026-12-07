import type { PrismaClient } from '@prisma/client';

/**
 * Puts staff on duty for a test: an active employee record and an arrival
 * clocked a minute ago. A patient is only ever oriented to staff on duty.
 */
export async function putOnDuty(prisma: PrismaClient, clinicId: string, userIds: string[]) {
  for (const userId of userIds) {
    const employee = await prisma.employee.create({ data: { clinicId, userId, firstName: 'Garde', lastName: 'E2E', shiftPattern: 'MANUAL' } });
    await prisma.attendance.create({ data: { employeeId: employee.id, clockInAt: new Date(Date.now() - 60_000), status: 'PRESENT' } });
  }
}

/** Removes what putOnDuty created (before deleting the users). */
export async function releaseDuty(prisma: PrismaClient, clinicId: string) {
  await prisma.attendance.deleteMany({ where: { employee: { clinicId } } }).catch(() => undefined);
  await prisma.employee.deleteMany({ where: { clinicId } }).catch(() => undefined);
}
