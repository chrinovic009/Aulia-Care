import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { cleanReadings, readingSummary } from './monitor-readings';

/**
 * Readings of a compatible monitor (Connected Care gateway, optional layer).
 * The monitor is a care resource (MACHINE) of a unit; its readings go to the
 * episode it is assigned to: the anesthesia sheet in a surgical unit, the
 * vitals elsewhere. Each value says it came from the monitor and can be
 * corrected with a documented reason like any other value.
 */
@Injectable()
export class MonitorGatewayService {
  constructor(private readonly prisma: PrismaService) {}

  async ingest(input: { clinicId?: string; resourceId?: string; readings?: unknown }) {
    if (!input.clinicId || !input.resourceId) throw new BadRequestException('Établissement et moniteur requis.');
    const monitor = await this.prisma.careResource.findFirst({
      where: { id: input.resourceId, clinicId: input.clinicId, kind: 'MACHINE' },
      select: { id: true, code: true, careUnitId: true, assignedEpisodeId: true, careUnit: { select: { kind: true } } },
    });
    if (!monitor) throw new NotFoundException('Moniteur inconnu dans cet établissement.');
    if (!monitor.assignedEpisodeId) return { accepted: 0, reason: 'Moniteur non affecté à un patient.' };
    const episode = await this.prisma.careEpisode.findFirst({ where: { id: monitor.assignedEpisodeId, clinicId: input.clinicId, status: { in: ['IN_PROGRESS', 'PLANNED'] } }, select: { id: true, patientId: true } });
    if (!episode) return { accepted: 0, reason: 'Le séjour affecté au moniteur est clos.' };
    const readings = cleanReadings(input.readings);
    const type = monitor.careUnit.kind === 'SURGERY' ? 'ANESTHESIA_VITALS' : 'VITALS';
    // Idempotent replay: a reading already stored for this monitor at the same instant is skipped.
    const existing = await this.prisma.careEvent.findMany({ where: { episodeId: episode.id, type, occurredAt: { in: readings.map((reading) => reading.at) } }, select: { occurredAt: true, payload: true } });
    const seen = new Set(existing.filter((row) => (row.payload as Record<string, unknown> | null)?.monitorId === monitor.id).map((row) => row.occurredAt.getTime()));
    const fresh = readings.filter((reading) => !seen.has(reading.at.getTime()));
    if (fresh.length) {
      await this.prisma.careEvent.createMany({
        data: fresh.map((reading) => ({
          clinicId: input.clinicId!, careUnitId: monitor.careUnitId, episodeId: episode.id, patientId: episode.patientId, type, authorRole: 'SYSTEM', occurredAt: reading.at,
          summary: `${readingSummary(reading.values)} (moniteur ${monitor.code})`,
          payload: { ...reading.values, source: 'MONITOR', monitorId: monitor.id, monitorCode: monitor.code } as Prisma.InputJsonValue,
        })),
      });
    }
    return { accepted: fresh.length, duplicates: readings.length - fresh.length };
  }
}
