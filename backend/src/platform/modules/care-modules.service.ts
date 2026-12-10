import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { RoleSlug } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CARE_MODULES, MODULE_KEYS, moduleForUnitKind, moduleLabel, moduleRequiredFor, SIZE_PRESETS, validateModules } from './care-modules.catalog';

export type ModulesSnapshot = { configured: boolean; preset: string | null; enabledModules: string[]; configurationVersion: number; updatedAt: Date | null };

/**
 * Module entitlements of each establishment. An establishment without a
 * configuration keeps every module (the behaviour before this feature), so
 * existing installations are not cut off; the DEV narrows them down.
 */
@Injectable()
export class CareModulesService {
  private readonly cache = new Map<string, { expiresAt: number; value: ModulesSnapshot }>();

  constructor(private readonly prisma: PrismaService) {}

  catalog() {
    return {
      modules: CARE_MODULES.map(({ key, label, description, group, requires, requiresAny, unitKinds }) => ({ key, label, description, group, requires: requires ?? [], requiresAny: requiresAny ?? [], unitKinds: unitKinds ?? [] })),
      presets: Object.entries(SIZE_PRESETS).map(([key, preset]) => ({ key, ...preset })),
    };
  }

  async snapshot(clinicId: string, force = false): Promise<ModulesSnapshot> {
    const cached = this.cache.get(clinicId);
    if (!force && cached && cached.expiresAt > Date.now()) return cached.value;
    const row = await this.prisma.clinicModuleConfiguration.findUnique({ where: { clinicId } });
    const value: ModulesSnapshot = row
      ? { configured: true, preset: row.preset, enabledModules: row.enabledModules.filter((key) => MODULE_KEYS.includes(key)), configurationVersion: row.configurationVersion, updatedAt: row.updatedAt }
      : { configured: false, preset: null, enabledModules: [...MODULE_KEYS], configurationVersion: 0, updatedAt: null };
    this.cache.set(clinicId, { value, expiresAt: Date.now() + 15_000 });
    return value;
  }

  /** Called by the platform guard for every authenticated staff request. */
  async assertRequestAllowed(clinicId: string, path: string, method: string) {
    const required = moduleRequiredFor(path, method);
    if (!required) return;
    const snapshot = await this.snapshot(clinicId);
    if (!snapshot.enabledModules.includes(required)) throw new ForbiddenException(`Le module « ${moduleLabel(required)} » n’est pas activé pour votre établissement.`);
  }

  /** A care unit of a given kind exists only if its module is enabled. */
  async assertUnitKindAllowed(clinicId: string, kind: string) {
    const required = moduleForUnitKind(kind);
    if (!required) return;
    const snapshot = await this.snapshot(clinicId, true);
    if (!snapshot.enabledModules.includes(required)) throw new ForbiddenException(`Le module « ${moduleLabel(required)} » n’est pas activé : impossible de créer cette unité.`);
  }

  /** Keeps only the care units whose module is enabled for the user's establishment. */
  async visibleUnits<T>(userId: string | undefined, rows: T[], kindOf: (row: T) => string | null | undefined) {
    const user = userId ? await this.prisma.user.findUnique({ where: { id: userId }, select: { clinicId: true } }) : null;
    if (!user?.clinicId) return rows;
    const enabled = (await this.snapshot(user.clinicId)).enabledModules;
    return rows.filter((row) => { const kind = kindOf(row); const required = kind ? moduleForUnitKind(kind) : null; return !required || enabled.includes(required); });
  }

  private assertDev(role: string | null | undefined) {
    if (role !== RoleSlug.DEV) throw new ForbiddenException('Seul le développeur de la plateforme règle les modules d’un établissement.');
  }

  async forClinic(clinicId: string, role: string | null | undefined) {
    this.assertDev(role);
    const clinic = await this.prisma.clinic.findFirst({ where: { id: clinicId, deletedAt: null }, select: { id: true, name: true, establishmentType: true } });
    if (!clinic) throw new NotFoundException('Établissement introuvable.');
    const [snapshot, units] = await Promise.all([
      this.snapshot(clinicId, true),
      this.prisma.careUnit.groupBy({ by: ['kind'], where: { clinicId }, _count: { _all: true } }),
    ]);
    return { clinic, ...snapshot, unitsByKind: Object.fromEntries(units.map((row) => [row.kind, row._count._all])) };
  }

  async configure(clinicId: string, input: { preset?: string | null; modules?: unknown }, actor: { userId?: string; role?: string | null }) {
    this.assertDev(actor.role);
    const clinic = await this.prisma.clinic.findFirst({ where: { id: clinicId, deletedAt: null }, select: { id: true } });
    if (!clinic) throw new NotFoundException('Établissement introuvable.');
    let modules: string[];
    try { modules = validateModules(input.modules); } catch (error) { throw new BadRequestException((error as Error).message); }
    const preset = input.preset && input.preset in SIZE_PRESETS ? input.preset : null;
    const before = await this.snapshot(clinicId, true);
    const saved = await this.prisma.clinicModuleConfiguration.upsert({
      where: { clinicId },
      create: { clinicId, preset, enabledModules: modules, updatedById: actor.userId ?? null },
      update: { preset, enabledModules: modules, configurationVersion: { increment: 1 }, updatedById: actor.userId ?? null },
    });
    await this.prisma.auditTrail.create({ data: { actorId: actor.userId ?? null, entity: 'ClinicModuleConfiguration', entityId: saved.id, action: 'UPDATE', before: { clinicId, preset: before.preset, enabledModules: before.enabledModules }, after: { clinicId, preset, enabledModules: modules, version: saved.configurationVersion } } });
    this.cache.delete(clinicId);
    const disabledWithUnits = await this.prisma.careUnit.findMany({ where: { clinicId, kind: { in: CARE_MODULES.filter((m) => !modules.includes(m.key)).flatMap((m) => m.unitKinds ?? []) as never[] } }, select: { name: true, kind: true } });
    return { ...(await this.snapshot(clinicId, true)), warnings: disabledWithUnits.map((unit) => `L’unité « ${unit.name} » existe mais son module est désactivé : elle reste en base, masquée aux équipes.`) };
  }
}
