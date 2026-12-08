import type { PrismaService } from '../prisma/prisma.service';
import { clinicDate } from '../core/clinic-time';

/** The day (clinic time zone) as a UTC date, the key of the rate of the day. */
export async function clinicToday(db: Pick<PrismaService, 'clinic'>, clinicId: string, now = new Date()) {
  const clinic = await db.clinic.findUnique({ where: { id: clinicId }, select: { timezone: true } });
  const day = clinicDate(now, clinic?.timezone || 'Africa/Lubumbashi');
  return new Date(Date.UTC(day.year, day.month - 1, day.day));
}

/** Rate of the day, or the latest one set before (a rate is never invented). */
export async function rateOfDay(db: Pick<PrismaService, 'clinic' | 'exchangeRate'>, clinicId: string) {
  const today = await clinicToday(db, clinicId);
  const row = await db.exchangeRate.findFirst({ where: { clinicId, day: { lte: today } }, orderBy: { day: 'desc' }, select: { usdToCdf: true, day: true } });
  return row ? { usdToCdf: Number(row.usdToCdf), day: row.day, isToday: row.day.getTime() === today.getTime() } : null;
}
