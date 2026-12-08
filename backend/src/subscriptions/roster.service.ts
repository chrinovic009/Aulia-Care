import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditAction, RoleSlug, SubscriptionEmployeeStatus } from '@prisma/client';
import { AuthenticatedActor, ClinicContextService } from '../core/clinic-context.service';
import { PrismaService } from '../prisma/prisma.service';
import { alignRows, diffRoster, normalizePolicy, parseRoster, RosterEmployee, rosterPeriod } from './roster';
import { pdfLines } from './roster-pdf';

const RECEPTION: RoleSlug[] = [RoleSlug.RECEPTIONIST, RoleSlug.ADMIN, RoleSlug.SUPER_ADMIN];
const MAX_EMPLOYEES = 5000;

type UploadedPdf = { buffer?: Buffer; mimetype?: string; size?: number; originalname?: string };

const text = (value: unknown, max: number) => String(value ?? '').trim().replace(/\s+/g, ' ').slice(0, max);

/**
 * The monthly list of a company's covered employees: the reception gives the
 * PDF the company sent, checks and corrects what was read, sees the entries,
 * the exits and the unchanged, and confirms. Employees absent from the list
 * are no longer covered: at their next visit they are private patients.
 */
@Injectable()
export class SubscriptionRosterService {
  constructor(private readonly prisma: PrismaService, private readonly clinicContext: ClinicContextService) {}

  private async reception(actorInput?: AuthenticatedActor) {
    const actor = await this.clinicContext.requireOperationalActor(actorInput);
    if (!RECEPTION.some((role) => actor.primaryRole === role || actor.roles.includes(role))) throw new ForbiddenException('La liste des abonnés est tenue par la réception.');
    return actor;
  }

  private async company(clinicId: string, id: string) {
    const company = await this.prisma.subscriptionCompany.findFirst({ where: { id, clinicId, deletedAt: null }, select: { id: true, name: true, rosterPeriod: true, rosterUpdatedAt: true } });
    if (!company) throw new NotFoundException('Entreprise introuvable dans cet établissement.');
    return company;
  }

  /** Reads the employees of the PDF, for the reception to check and correct. */
  async extract(companyId: string, file: UploadedPdf | undefined, actorInput?: AuthenticatedActor) {
    const actor = await this.reception(actorInput);
    await this.company(actor.clinicId, companyId);
    if (!file?.buffer?.length) throw new BadRequestException('Choisissez le PDF de la liste.');
    if (!String(file.mimetype ?? '').includes('pdf') && !/\.pdf$/i.test(file.originalname ?? '')) throw new BadRequestException('Le document doit être un PDF.');
    let lines;
    try {
      lines = await pdfLines(file.buffer);
    } catch {
      throw new BadRequestException('Ce PDF ne peut pas être lu (protégé ou endommagé). Saisissez la liste à la main.');
    }
    if (!lines.length) {
      return { employees: [] as RosterEmployee[], warnings: ['Ce PDF ne contient pas de texte (document scanné) : saisissez la liste à la main.'] };
    }
    return parseRoster(alignRows(lines));
  }

  private clean(list: unknown): RosterEmployee[] {
    if (!Array.isArray(list)) throw new BadRequestException('La liste des employés est vide.');
    if (list.length > MAX_EMPLOYEES) throw new BadRequestException(`Au plus ${MAX_EMPLOYEES} employés par liste.`);
    return list.map((raw, index) => {
      const item = (raw ?? {}) as Record<string, unknown>;
      const lastName = text(item.lastName, 80);
      const firstName = text(item.firstName, 80);
      const policyNumber = normalizePolicy(text(item.policyNumber, 60));
      if (!lastName && !firstName) throw new BadRequestException(`Ligne ${index + 1} : le nom est obligatoire.`);
      if (!policyNumber) throw new BadRequestException(`${[lastName, firstName].join(' ')} : le numéro de police est obligatoire.`);
      const gender = item.gender === 'M' || item.gender === 'F' ? item.gender : null;
      const birth = text(item.dateOfBirth, 10);
      const dateOfBirth = /^\d{4}-\d{2}-\d{2}$/.test(birth) && !Number.isNaN(new Date(birth).getTime()) ? birth : null;
      return {
        lastName, firstName, middleName: text(item.middleName, 80) || null, policyNumber, gender, dateOfBirth,
        phone: text(item.phone, 20) || null, profession: text(item.profession, 80) || null, employeeNumber: text(item.employeeNumber, 40) || null,
      };
    });
  }

  private async registered(companyId: string) {
    const rows = await this.prisma.subscriptionEmployee.findMany({
      where: { companyId, deletedAt: null },
      select: { id: true, policyNumber: true, firstName: true, lastName: true, middleName: true, status: true, patientId: true },
    });
    return rows;
  }

  /** Entries, returns, unchanged and exits, before confirmation. */
  async preview(companyId: string, list: unknown, actorInput?: AuthenticatedActor) {
    const actor = await this.reception(actorInput);
    const company = await this.company(actor.clinicId, companyId);
    const diff = diffRoster(this.clean(list), await this.registered(company.id));
    return { ...diff, period: rosterPeriod(new Date()), lastPeriod: company.rosterPeriod, lastUpdatedAt: company.rosterUpdatedAt };
  }

  /** Confirms the list of the month. */
  async apply(companyId: string, list: unknown, period: string | undefined, actorInput?: AuthenticatedActor) {
    const actor = await this.reception(actorInput);
    const company = await this.company(actor.clinicId, companyId);
    const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(String(period ?? '')) ? String(period) : rosterPeriod(new Date());
    const employees = this.clean(list);
    const diff = diffRoster(employees, await this.registered(company.id));
    if (diff.duplicates.length) throw new BadRequestException(`Numéro de police en double dans la liste : ${diff.duplicates.join(', ')}.`);
    const now = new Date();
    const result = await this.prisma.$transaction(async (tx) => {
      const birth = (value?: string | null) => (value ? new Date(`${value}T00:00:00.000Z`) : null);
      if (diff.added.length) {
        await tx.subscriptionEmployee.createMany({
          data: diff.added.map((item) => ({
            companyId: company.id, lastName: item.lastName, firstName: item.firstName, middleName: item.middleName ?? null, policyNumber: item.policyNumber,
            gender: item.gender ?? null, dateOfBirth: birth(item.dateOfBirth), phone: item.phone ?? null, profession: item.profession ?? null,
            employeeNumber: item.employeeNumber ?? null, status: SubscriptionEmployeeStatus.ACTIVE,
          })),
        });
      }
      for (const item of [...diff.returning, ...diff.unchanged]) {
        await tx.subscriptionEmployee.update({
          where: { id: item.id },
          data: {
            status: SubscriptionEmployeeStatus.ACTIVE, deletedAt: null, lastName: item.lastName, firstName: item.firstName,
            ...(item.middleName ? { middleName: item.middleName } : {}), ...(item.phone ? { phone: item.phone } : {}),
            ...(item.gender ? { gender: item.gender } : {}), ...(item.dateOfBirth ? { dateOfBirth: birth(item.dateOfBirth) } : {}),
          },
        });
      }
      if (diff.removed.length) {
        await tx.subscriptionEmployee.updateMany({ where: { id: { in: diff.removed.map((item) => item.id) } }, data: { status: SubscriptionEmployeeStatus.INACTIVE } });
      }
      await tx.subscriptionCompany.update({ where: { id: company.id }, data: { rosterPeriod: month, rosterUpdatedAt: now } });
      await tx.auditTrail.create({
        data: {
          actorId: actor.id, entity: 'SubscriptionCompany', entityId: company.id, action: AuditAction.UPDATE,
          after: { source: 'MONTHLY_ROSTER', clinicId: actor.clinicId, period: month, added: diff.added.length, returning: diff.returning.length, unchanged: diff.unchanged.length, removed: diff.removed.length },
        },
      });
      return { period: month, added: diff.added.length, returning: diff.returning.length, unchanged: diff.unchanged.length, removed: diff.removed.length };
    });
    return result;
  }
}
