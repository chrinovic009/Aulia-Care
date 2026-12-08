import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { RoleSlug } from '@prisma/client';
import { AuthenticatedActor, ClinicContextService } from '../core/clinic-context.service';
import { PrismaService } from '../prisma/prisma.service';
import { MEASURED_WORKFLOWS, summarize } from './workflow-metrics';

const READERS = ['ADMIN', 'SUPER_ADMIN', 'MEDICAL_DIRECTOR'];
const clamp = (value: unknown, max: number) => Math.max(0, Math.min(max, Math.round(Number(value) || 0)));

@Injectable()
export class WorkflowMetricsService {
  constructor(private readonly prisma: PrismaService, private readonly clinicContext: ClinicContextService) {}

  /** Records one measured workflow of the connected professional (no clinical content). */
  async record(input: { workflow?: string; outcome?: string; durationMs?: number; clicks?: number; fieldsTyped?: number; startedAt?: string }, actorInput?: AuthenticatedActor) {
    const actor = await this.clinicContext.requireOperationalActor(actorInput);
    const workflow = String(input.workflow ?? '');
    if (!MEASURED_WORKFLOWS[workflow]) throw new BadRequestException('Workflow non mesuré.');
    const startedAt = new Date(String(input.startedAt ?? ''));
    if (Number.isNaN(startedAt.getTime()) || startedAt.getTime() > Date.now() + 60_000) throw new BadRequestException('Début de mesure invalide.');
    await this.prisma.workflowMeasure.create({
      data: {
        clinicId: actor.clinicId, userId: actor.id, role: String(actor.primaryRole ?? ''), workflow,
        outcome: input.outcome === 'SAVED' ? 'SAVED' : 'CANCELLED',
        durationMs: clamp(input.durationMs, 4 * 3_600_000), clicks: clamp(input.clicks, 10_000), fieldsTyped: clamp(input.fieldsTyped, 10_000), startedAt,
      },
    });
    return { recorded: true };
  }

  /** Medians per workflow and per week over the period (default 12 weeks). */
  async summary(weeks: number | undefined, actorInput?: AuthenticatedActor) {
    const actor = await this.clinicContext.requireOperationalActor(actorInput);
    if (!READERS.some((role) => actor.primaryRole === role || actor.roles.includes(role as RoleSlug))) throw new ForbiddenException('La mesure de productivité est réservée à la direction.');
    const span = Math.min(52, Math.max(1, Number(weeks) || 12));
    const rows = await this.prisma.workflowMeasure.findMany({
      where: { clinicId: actor.clinicId, startedAt: { gte: new Date(Date.now() - span * 7 * 86_400_000) } },
      select: { workflow: true, startedAt: true, durationMs: true, clicks: true, fieldsTyped: true, outcome: true },
    });
    return { weeks: span, workflows: MEASURED_WORKFLOWS, rows: summarize(rows) };
  }
}
