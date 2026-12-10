import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, RoleSlug } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

type Db = PrismaService | Prisma.TransactionClient;

/** Platform console actions that the journal always keeps. */
export const PLATFORM_AUDIT_ACTIONS = [
  'CLINIC_CREATED', 'DIRECTOR_ASSIGNED', 'DIRECTOR_REVOKED', 'PERMISSIONS_CHANGED', 'ACCOUNT_SUSPENDED', 'ACCOUNT_REACTIVATED',
  'GROUP_CHANGED', 'PLAN_CHANGED', 'PLAN_DELETED', 'LICENCE_ACTIVATED', 'LICENCE_RENEWED', 'LICENCE_SUSPENDED', 'LICENCE_REACTIVATED', 'LICENCE_CANCELLED',
  'INVOICE_ISSUED', 'INVOICE_CANCELLED', 'PAYMENT_RECORDED', 'REFUND_RECORDED',
  'INSTALLATION_REGISTERED', 'RELEASE_CREATED', 'UPDATE_PUBLISHED', 'UPDATE_ROLLED_BACK',
  'SECURITY_SETTING_CHANGED', 'SECURITY_EVENT', 'MEDICAL_ACCESS_REQUESTED', 'MEDICAL_ACCESS_DECIDED',
  'TECHNICAL_INTERVENTION', 'SUPPORT_TICKET',
] as const;
export type PlatformAuditAction = (typeof PLATFORM_AUDIT_ACTIONS)[number];

@Injectable()
export class ConsoleAccessService {
  constructor(private readonly prisma: PrismaService) {}

  /** Only the platform owner's DEV account, without establishment, uses the console. */
  async requireDev(actorId?: string) {
    if (!actorId) throw new ForbiddenException('Compte DEV authentifié requis.');
    const actor = await this.prisma.user.findUnique({
      where: { id: actorId },
      select: { id: true, primaryRole: true, status: true, deletedAt: true, clinicId: true, displayName: true },
    });
    if (!actor || actor.deletedAt || actor.status !== 'ACTIVE' || actor.primaryRole !== RoleSlug.DEV || actor.clinicId) {
      throw new ForbiddenException('La console plateforme est réservée au compte DEV propriétaire du logiciel.');
    }
    return actor;
  }

  async requireClinic(clinicId: string, db: Db = this.prisma) {
    const clinic = await db.clinic.findFirst({ where: { id: clinicId, deletedAt: null }, select: { id: true, name: true, status: true, currency: true } });
    if (!clinic) throw new NotFoundException('Établissement introuvable ou archivé.');
    return clinic;
  }

  /** Append-only platform journal. */
  async audit(db: Db, entry: { actorId: string | null; action: PlatformAuditAction; clinicId?: string | null; target?: string | null; summary: string; metadata?: Prisma.InputJsonValue }) {
    await db.platformAuditEvent.create({
      data: {
        actorId: entry.actorId,
        action: entry.action,
        clinicId: entry.clinicId ?? null,
        target: entry.target ?? null,
        summary: entry.summary.slice(0, 500),
        ...(entry.metadata !== undefined ? { metadata: entry.metadata } : {}),
      },
    });
  }
}

export const toNumber = (value: Prisma.Decimal | number | string | null | undefined): number => (value == null ? 0 : Number(value));

export function requireText(value: unknown, label: string, max = 500): string {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text) throw new BadRequestException(`${label} est obligatoire.`);
  return text.slice(0, max);
}
