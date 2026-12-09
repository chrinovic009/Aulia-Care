import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, RoleSlug } from '@prisma/client';
import { AuthenticatedActor, ClinicContextService } from '../core/clinic-context.service';
import { PrismaService } from '../prisma/prisma.service';
import { ANTIBIOTICS, normaliseSusceptibility, resistanceFlags, resistanceRates, Susceptibility, urineSignificant } from './micro-rules';

const LAB: RoleSlug[] = [RoleSlug.LAB_TECHNICIAN, RoleSlug.LAB_MANAGER];
const READERS: RoleSlug[] = [...LAB, RoleSlug.PHYSICIAN, RoleSlug.SURGEON, RoleSlug.MEDICAL_DIRECTOR, RoleSlug.PHARMACIST];
const SPECIMENS = ['URINES', 'SANG', 'PUS', 'LCR', 'SELLES', 'CRACHATS', 'PRELEVEMENT_VAGINAL', 'PRELEVEMENT_URETRAL', 'LIQUIDE_PLEURAL', 'LIQUIDE_ASCITE', 'CATHETER', 'AUTRE'];
const text = (value: unknown, max = 2000) => (typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null);
const FLAG_LABEL: Record<string, string> = { SARM: 'SARM', BLSE_SUSPECTEE: 'BLSE suspectée', RESISTANCE_CARBAPENEMES: 'résistance aux carbapénèmes', ERV: 'ERV' };

/**
 * Microbiology bench: culture of a sample, reading, isolates with count and
 * antibiogram, multi-resistant organism flags, biological validation by the
 * laboratory manager (who never validates their own reading) and local
 * resistance statistics for antibiotic prescribing.
 */
@Injectable()
export class MicrobiologyService {
  constructor(private readonly prisma: PrismaService, private readonly clinicContext: ClinicContextService) {}

  private async actor(input: AuthenticatedActor | undefined, roles: RoleSlug[], message = 'Réservé au laboratoire.') {
    const actor = await this.clinicContext.requireOperationalActor(input);
    if (!roles.some((role) => actor.primaryRole === role || actor.roles.includes(role))) throw new ForbiddenException(message);
    return actor;
  }
  private async culture(clinicId: string, id: string) {
    const culture = await this.prisma.microCulture.findFirst({ where: { id, clinicId }, include: { isolates: true } });
    if (!culture) throw new NotFoundException('Culture introuvable.');
    return culture;
  }

  reference() {
    return { specimens: SPECIMENS, antibiotics: ANTIBIOTICS };
  }

  /** Samples waiting for a culture, and the cultures in progress or to validate. */
  async bench(actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, READERS);
    const [waiting, cultures] = await Promise.all([
      this.prisma.labRequestItem.findMany({ where: { deletedAt: null, microCulture: null, status: { in: ['COLLECTED', 'RECEIVED', 'IN_ANALYSIS'] }, labRequest: { clinicId: actor.clinicId, deletedAt: null }, labTest: { OR: [{ name: { contains: 'culture', mode: 'insensitive' } }, { name: { contains: 'ECBU', mode: 'insensitive' } }, { name: { contains: 'hémoculture', mode: 'insensitive' } }, { name: { contains: 'coproculture', mode: 'insensitive' } }, { name: { contains: 'antibiogramme', mode: 'insensitive' } }] } }, take: 100, orderBy: { requestedAt: 'asc' }, select: { id: true, specimenLabel: true, requestedAt: true, labTest: { select: { name: true } }, labRequest: { select: { patient: { select: { id: true, firstName: true, lastName: true } } } } } }),
      this.prisma.microCulture.findMany({ where: { clinicId: actor.clinicId, OR: [{ status: { not: 'VALIDE' } }, { validatedAt: { gte: new Date(Date.now() - 14 * 86_400_000) } }] }, orderBy: { inoculatedAt: 'desc' }, take: 200, include: { isolates: true, patient: { select: { id: true, firstName: true, lastName: true } }, labRequestItem: { select: { specimenLabel: true, labTest: { select: { name: true } } } } } }),
    ]);
    return { waiting, cultures };
  }

  async start(input: { labRequestItemId?: string; specimenType?: string; directExam?: string; gramStain?: string }, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, LAB);
    if (!SPECIMENS.includes(String(input.specimenType))) throw new BadRequestException('Type de prélèvement requis.');
    const item = await this.prisma.labRequestItem.findFirst({ where: { id: String(input.labRequestItemId ?? ''), deletedAt: null, labRequest: { clinicId: actor.clinicId } }, select: { id: true, status: true, labRequest: { select: { patientId: true } } } });
    if (!item) throw new NotFoundException('Examen introuvable.');
    if (!['COLLECTED', 'RECEIVED', 'IN_ANALYSIS'].includes(item.status)) throw new ConflictException('L’échantillon doit être prélevé et reçu au laboratoire.');
    try {
      return await this.prisma.$transaction(async (tx) => {
        const culture = await tx.microCulture.create({ data: { clinicId: actor.clinicId, labRequestItemId: item.id, patientId: item.labRequest.patientId, specimenType: String(input.specimenType), directExam: text(input.directExam), gramStain: text(input.gramStain, 500), inoculatedById: actor.id } });
        await tx.labRequestItem.update({ where: { id: item.id }, data: { status: 'IN_ANALYSIS', analysisStartedAt: new Date() } });
        return culture;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException('Une culture existe déjà pour cet échantillon.');
      throw error;
    }
  }

  async read(id: string, input: { result?: string; conclusion?: string }, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, LAB);
    const culture = await this.culture(actor.clinicId, id);
    if (culture.status === 'VALIDE') throw new ConflictException('Culture déjà validée.');
    if (input.result !== 'NEGATIVE' && input.result !== 'POSITIVE') throw new BadRequestException('Lecture : NEGATIVE ou POSITIVE.');
    if (input.result === 'NEGATIVE' && culture.isolates.length) throw new ConflictException('Des germes sont déjà enregistrés pour cette culture.');
    return this.prisma.microCulture.update({ where: { id }, data: { status: input.result === 'NEGATIVE' ? 'NEGATIVE' : 'POSITIVE', readById: actor.id, readAt: new Date(), conclusion: text(input.conclusion) ?? culture.conclusion } });
  }

  async addIsolate(id: string, input: { organism?: string; cfuPerMl?: number; susceptibility?: unknown[] }, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, LAB);
    const culture = await this.culture(actor.clinicId, id);
    if (culture.status === 'VALIDE') throw new ConflictException('Culture déjà validée.');
    if (culture.status === 'NEGATIVE') throw new ConflictException('Culture lue négative.');
    const organism = text(input.organism, 160);
    if (!organism) throw new BadRequestException('Germe identifié requis.');
    let rows: Susceptibility[] = [];
    if (Array.isArray(input.susceptibility) && input.susceptibility.length) {
      try { rows = normaliseSusceptibility(input.susceptibility); } catch (error) { throw new BadRequestException((error as Error).message); }
    }
    const cfu = input.cfuPerMl === undefined || input.cfuPerMl === null ? null : Number(input.cfuPerMl);
    if (cfu !== null && (!Number.isFinite(cfu) || cfu < 0)) throw new BadRequestException('Numération invalide.');
    const flags = resistanceFlags(organism, rows);
    return this.prisma.$transaction(async (tx) => {
      const isolate = await tx.microIsolate.create({ data: { clinicId: actor.clinicId, cultureId: id, organism, cfuPerMl: cfu, significant: culture.specimenType === 'URINES' ? urineSignificant(organism, cfu) : null, susceptibility: rows as unknown as Prisma.InputJsonValue, flags, recordedById: actor.id } });
      await tx.microCulture.update({ where: { id }, data: { status: 'POSITIVE', readById: culture.readById ?? actor.id, readAt: culture.readAt ?? new Date() } });
      return isolate;
    });
  }

  /** Biological validation: the result goes into the patient's laboratory results, multi-resistance is signalled. */
  async validate(id: string, conclusion: string | undefined, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, [RoleSlug.LAB_MANAGER], 'Validation biologique par le responsable du laboratoire.');
    const culture = await this.culture(actor.clinicId, id);
    if (culture.status === 'VALIDE') throw new ConflictException('Culture déjà validée.');
    if (culture.status === 'EN_CULTURE') throw new BadRequestException('La culture n’a pas encore été lue.');
    if (culture.readById === actor.id || culture.isolates.some((isolate) => isolate.recordedById === actor.id)) throw new ForbiddenException('La validation biologique est faite par une autre personne que celle qui a lu la culture.');
    const final = text(conclusion) ?? culture.conclusion;
    if (!final) throw new BadRequestException('Conclusion requise.');
    const item = await this.prisma.labRequestItem.findUnique({ where: { id: culture.labRequestItemId }, select: { labRequestId: true, labTest: { select: { code: true, name: true } } } });
    const flags = [...new Set(culture.isolates.flatMap((isolate) => isolate.flags))];
    const summary = culture.status === 'NEGATIVE' ? `Culture négative. ${final}` : [
      ...culture.isolates.map((isolate) => {
        const ab = (isolate.susceptibility as unknown as Susceptibility[] | null) ?? [];
        return `${isolate.organism}${isolate.cfuPerMl !== null ? ` (10^${Math.round(Math.log10(Math.max(isolate.cfuPerMl, 1)))} UFC/mL${isolate.significant === false ? ', non significatif' : ''})` : ''}${isolate.flags.length ? ` — ${isolate.flags.map((flag) => FLAG_LABEL[flag] ?? flag).join(', ')}` : ''}${ab.length ? ` : ${ab.map((row) => `${row.antibiotic} ${row.sir}`).join(', ')}` : ''}`;
      }),
      final,
    ].join('\n');
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.microCulture.update({ where: { id }, data: { status: 'VALIDE', conclusion: final, validatedById: actor.id, validatedAt: now } });
      await tx.labResult.create({ data: { labRequestId: item!.labRequestId, labRequestItemId: culture.labRequestItemId, resultCode: item!.labTest.code, resultName: item!.labTest.name, resultType: 'TEXT', resultStatus: 'BIOLOGICALLY_VALIDATED', resultValue: culture.status === 'NEGATIVE' ? 'Négatif' : 'Positif', textValue: summary, interpretation: flags.length ? `BMR : ${flags.map((flag) => FLAG_LABEL[flag] ?? flag).join(', ')}` : null, reportedById: culture.readById ?? culture.inoculatedById, technicalValidatedById: culture.readById, technicalValidationAt: culture.readAt, biologicalValidatedById: actor.id, biologicalValidationAt: now } });
      await tx.labRequestItem.update({ where: { id: culture.labRequestItemId }, data: { status: 'AVAILABLE', completedAt: now } });
      if (flags.length) await tx.qualityRecord.create({ data: { clinicId: actor.clinicId, kind: 'INFECTION_NOSOCOMIALE', patientId: culture.patientId, refId: id, data: { site: 'AUTRE', germe: culture.isolates.map((i) => i.organism).join(', '), bmr: flags, source: 'MICROBIOLOGIE' }, level: 'A_CONFIRMER', alert: true, message: `Bactérie multirésistante (${flags.map((flag) => FLAG_LABEL[flag] ?? flag).join(', ')}) : précautions contact, avis de l’équipe d’hygiène.`, recordedById: actor.id } });
      await tx.auditTrail.create({ data: { actorId: actor.id, entity: 'MicroCulture', entityId: id, action: 'APPROVE', after: { status: 'VALIDE', flags } } });
    });
    return { id, status: 'VALIDE', flags, summary };
  }

  /** Local resistance rates (first isolate per patient) for empirical antibiotic choices. */
  async statistics(days: number, actorInput?: AuthenticatedActor) {
    const actor = await this.actor(actorInput, READERS);
    const since = new Date(Date.now() - Math.min(Math.max(days || 365, 30), 730) * 86_400_000);
    const isolates = await this.prisma.microIsolate.findMany({ where: { clinicId: actor.clinicId, culture: { status: 'VALIDE', validatedAt: { gte: since } } }, orderBy: { recordedAt: 'asc' }, select: { organism: true, susceptibility: true, flags: true, culture: { select: { patientId: true } } } });
    const rates = resistanceRates(isolates.map((row) => ({ patientId: row.culture.patientId, organism: row.organism, susceptibility: (row.susceptibility as unknown as Susceptibility[] | null) ?? [] })));
    const flags: Record<string, number> = {};
    for (const row of isolates) for (const flag of row.flags) flags[flag] = (flags[flag] ?? 0) + 1;
    return { since, isolates: isolates.length, flags, rates };
  }
}
