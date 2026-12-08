import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PatientWorkflowStatus, RoleSlug } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { clinicDate, clinicDateFromSerial, clinicDaySerial, clinicMinuteOfDay, clinicWallClockToUtc } from '../core/clinic-time';
import { parseClockTime } from '../core/operational-policy';
import { workDaysInput, worksPermanentDay } from '../core/permanent-work-days';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { isStaffRole } from '../core/tenant-roles';
import { SPECIALTY_ROLES, findSpecialty } from '../reference/medical-specialties';
import * as bcrypt from 'bcrypt';
import { generateTemporaryPassword } from '../auth/password-policy';
import { openAccessCode, sealAccessCode } from '../auth/access-code-vault';

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  private async requireAdminClinic(actorId?: string) {
    if (!actorId) throw new ForbiddenException('Administrateur authentifié requis.');
    const actor = await this.prisma.user.findUnique({
      where: { id: actorId },
      select: { id: true, clinicId: true, primaryRole: true, status: true, deletedAt: true },
    });
    if (!actor || actor.deletedAt || actor.status !== 'ACTIVE' || actor.primaryRole !== RoleSlug.ADMIN || !actor.clinicId) {
      throw new ForbiddenException("Vous n'avez pas encore d'administrateur actif pour votre établissement. Seul un administrateur actif de cet établissement peut créer du personnel.");
    }
    return actor;
  }

  private async requireSuperAdminClinic(actorId?: string) {
    if (!actorId) throw new ForbiddenException('Super Admin authentifié requis.');
    const actor = await this.prisma.user.findUnique({
      where: { id: actorId },
      select: { id: true, clinicId: true, primaryRole: true, status: true, deletedAt: true },
    });
    if (!actor || actor.deletedAt || actor.status !== 'ACTIVE' || actor.primaryRole !== RoleSlug.SUPER_ADMIN || !actor.clinicId) {
      throw new ForbiddenException('Seul le Super Admin actif de cet établissement peut créer un administrateur.');
    }
    return actor;
  }

  private async requireAdministrativeClinic(actorId?: string) {
  if (!actorId) {
    throw new ForbiddenException('Administrateur authentifié requis.');
  }

  const actor = await this.prisma.user.findUnique({
    where: { id: actorId },
    select: {
      id: true,
      clinicId: true,
      primaryRole: true,
      status: true,
      deletedAt: true,
    },
  });

  const allowedRoles: RoleSlug[] = [
    RoleSlug.SUPER_ADMIN,
    RoleSlug.ADMIN,
  ];

  if (
    !actor ||
    actor.deletedAt ||
    actor.status !== 'ACTIVE' ||
    !actor.clinicId ||
    !allowedRoles.includes(actor.primaryRole)
  ) {
    throw new ForbiddenException(
      "Seul un Super Admin ou un administrateur actif de cet établissement peut consulter le personnel.",
    );
  }

  return actor;
}

  private async requireSameClinicUser(id: string, actorId?: string) {
    const actor = await this.requireAdminClinic(actorId);
    const target = await this.prisma.user.findFirst({ where: { id, clinicId: actor.clinicId, deletedAt: null } });
    if (!target) throw new NotFoundException('Employé introuvable dans votre clinique.');
    return { actor, target };
  }

  private async requireActiveClinicUser(actorId?: string) {
    if (!actorId) {
      throw new ForbiddenException('Utilisateur authentifié requis.');
    }

    const actor = await this.prisma.user.findUnique({
      where: { id: actorId },
      select: {
        id: true,
        clinicId: true,
        primaryRole: true,
        status: true,
        deletedAt: true,
      },
    });

    if (
      !actor ||
      actor.deletedAt ||
      actor.status !== 'ACTIVE' ||
      !actor.clinicId ||
      actor.primaryRole === RoleSlug.DEV
    ) {
      throw new ForbiddenException(
        'Utilisateur non rattaché à un établissement actif.',
      );
    }

    return actor;
  }

  private normalize(value?: string | null) {
    return String(value || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();
  }

  /** Limited, clinic-scoped directory used for the nurse's vital-sign routing. */
  async findAvailablePhysicians(actorId?: string) {
    if (!actorId) throw new ForbiddenException('Utilisateur authentifié requis.');
    const actor = await this.prisma.user.findUnique({
      where: { id: actorId },
      select: { clinicId: true, status: true, deletedAt: true },
    });
    if (!actor || actor.deletedAt || actor.status !== 'ACTIVE' || !actor.clinicId) {
      throw new ForbiddenException('Utilisateur non rattaché à un établissement actif.');
    }

    return this.prisma.user.findMany({
      where: {
        primaryRole: RoleSlug.PHYSICIAN,
        status: 'ACTIVE',
        deletedAt: null,
        clinicId: actor.clinicId,
      },
      select: {
        id: true,
        displayName: true,
        firstName: true,
        lastName: true,
        specialty: true,
      },
      orderBy: [{ displayName: 'asc' }, { lastName: 'asc' }],
    });
  }

  /** Minimal location exposed to the connected staff member for a patient call.
   * It is never a directory of other staff locations. */
  async findMyWorkLocation(userId?: string) {
    const actor = userId
      ? await this.prisma.user.findUnique({ where: { id: userId }, select: { clinicId: true, status: true, deletedAt: true } })
      : null;
    if (!actor || actor.deletedAt || actor.status !== 'ACTIVE' || !actor.clinicId) {
      throw new ForbiddenException('Utilisateur non rattaché à un établissement actif.');
    }
    if (!userId) throw new NotFoundException('Utilisateur authentifié requis.');
    const assignment = await this.prisma.roomStaffAssignment.findFirst({
      where: { userId, active: true, user: { clinicId: actor.clinicId, status: 'ACTIVE', deletedAt: null }, room: { serviceUnit: { clinicId: actor.clinicId, deletedAt: null } } },
      select: { room: { select: { id: true, number: true, name: true, location: true, serviceUnit: { select: { name: true } } } } },
      orderBy: { assignedAt: 'desc' },
    });
    if (!assignment?.room) return null;
    return {
      roomId: assignment.room.id,
      roomName: assignment.room.name || assignment.room.number,
      roomNumber: assignment.room.number,
      location: assignment.room.location || assignment.room.serviceUnit.name,
      service: assignment.room.serviceUnit.name,
    };
  }

  private async resolvePrimaryRole(dto: {
    primaryRole?: RoleSlug | null;
    departmentId?: string | null;
    isResponsible?: boolean;
    isDepartmentResponsible?: boolean;
  }, clinicId: string) {
    if (!dto.departmentId) return dto.primaryRole;

    const department = await this.prisma.department.findFirst({
      where: { id: dto.departmentId, clinicId, deletedAt: null },
      select: { name: true },
    });
    if (!department) {
      throw new BadRequestException('Departement introuvable.');
    }

    const isLaboratory = this.normalize(department.name) === 'laboratoire';
    if (!isLaboratory) return dto.primaryRole || RoleSlug.NURSE;

    return dto.isResponsible || dto.isDepartmentResponsible ? RoleSlug.LAB_MANAGER : RoleSlug.LAB_TECHNICIAN;
  }

  /**
   * The administrator issues a new random temporary password (forgotten
   * password, suspected compromise). It is returned once; the holder must
   * choose their own at the next sign-in and their open sessions end now.
   */
  async resetPassword(id: string, actorId?: string) {
    const { actor, target } = await this.requireSameClinicUser(id, actorId);
    if (target.id === actor.id) throw new BadRequestException('Utilisez « Changer mon mot de passe » pour votre propre compte.');
    if (!isStaffRole(target.primaryRole) && target.primaryRole !== RoleSlug.ADMIN) throw new ForbiddenException('Ce compte ne relève pas de l’administration de l’établissement.');
    const generatedPassword = generateTemporaryPassword();
    await this.prisma.user.update({ where: { id }, data: await this.accessCodeData(generatedPassword, 'RESET', actor.id) });
    await this.prisma.passwordResetRequest.updateMany({ where: { userId: id, status: 'PENDING' }, data: { status: 'APPROVED', decidedAt: new Date(), decidedById: actor.id } });
    await this.revokeSessionsAfterReset(id, actor.id);
    return { id, username: target.username, generatedPassword };
  }

  /** Who may approve a forgotten-password request for this account. */
  private canApproveReset(actorRole: RoleSlug | null, targetRole: RoleSlug | null) {
    if (targetRole === RoleSlug.ADMIN) return actorRole === RoleSlug.SUPER_ADMIN;
    if (isStaffRole(targetRole)) return actorRole === RoleSlug.ADMIN || actorRole === RoleSlug.SUPER_ADMIN;
    return false;
  }

  /** Forgotten-password requests waiting for this administrator. */
  /**
   * 6-digit codes issued and not yet used, visible to the administrators who
   * may issue them (staff: administrator or Super Admin; administrator: Super
   * Admin) until the holder has signed in with the code.
   */
  async pendingAccessCodes(actorId?: string) {
    const actor = await this.requireAdministrativeClinic(actorId);
    const rows = await this.prisma.user.findMany({
      where: { clinicId: actor.clinicId, deletedAt: null, mustChangePassword: true, temporaryCodeCipher: { not: null } },
      select: {
        id: true, firstName: true, lastName: true, displayName: true, username: true, primaryRole: true,
        temporaryCodeCipher: true, temporaryCodeReason: true, temporaryCodeIssuedAt: true, temporaryPasswordAttempts: true,
      },
      orderBy: { temporaryCodeIssuedAt: 'desc' },
    });
    return rows
      .filter((row) => row.id !== actor.id && this.canApproveReset(actor.primaryRole, row.primaryRole))
      .map((row) => ({
        userId: row.id, name: row.displayName || `${row.firstName} ${row.lastName}`.trim(), username: row.username, primaryRole: row.primaryRole,
        reason: row.temporaryCodeReason ?? 'NEW_ACCOUNT', issuedAt: row.temporaryCodeIssuedAt, wrongAttempts: row.temporaryPasswordAttempts,
      }));
  }

  /**
   * Shows one pending code to an administrator who may hand it over. Every
   * reveal is recorded and shown to the holder at first sign-in, so a code
   * read by someone else does not go unnoticed (second pair of eyes).
   */
  async revealAccessCode(userId: string, actorId?: string) {
    const actor = await this.requireAdministrativeClinic(actorId);
    const target = await this.prisma.user.findFirst({
      where: { id: userId, clinicId: actor.clinicId, deletedAt: null, mustChangePassword: true, temporaryCodeCipher: { not: null } },
      select: { id: true, username: true, primaryRole: true, temporaryCodeCipher: true },
    });
    if (!target || target.id === actor.id || !this.canApproveReset(actor.primaryRole, target.primaryRole)) throw new NotFoundException('Aucun code à remettre pour ce compte.');
    const code = openAccessCode(target.temporaryCodeCipher!);
    if (!code) throw new BadRequestException('Ce code ne peut plus être lu : générez-en un nouveau.');
    await this.prisma.auditTrail.create({ data: { actorId: actor.id, entity: 'USER', entityId: target.id, action: 'UPDATE', after: { event: 'ACCESS_CODE_REVEALED', targetUserId: target.id } } });
    return { userId: target.id, username: target.username, code };
  }

  /** Fields of an account that receives a new 6-digit code (valid until used). */
  private async accessCodeData(code: string, reason: 'NEW_ACCOUNT' | 'RESET', issuedById: string) {
    return {
      passwordHash: await bcrypt.hash(code, 12), mustChangePassword: true, temporaryPasswordExpiresAt: null, temporaryPasswordAttempts: 0,
      temporaryCodeCipher: sealAccessCode(code), temporaryCodeReason: reason, temporaryCodeIssuedAt: new Date(), temporaryCodeIssuedById: issuedById,
    };
  }

  async passwordResetRequests(actorId?: string) {
    const actor = await this.requireAdministrativeClinic(actorId);
    const rows = await this.prisma.passwordResetRequest.findMany({
      where: { status: 'PENDING', user: { clinicId: actor.clinicId, deletedAt: null } },
      include: { user: { select: { id: true, firstName: true, lastName: true, displayName: true, username: true, primaryRole: true, Employee: { select: { employeeNumber: true }, take: 1 } } } },
      orderBy: { requestedAt: 'asc' },
    });
    return rows.filter((row) => row.user.id !== actor.id && this.canApproveReset(actor.primaryRole, row.user.primaryRole));
  }

  /**
   * The administrator approves: a new 6-digit code replaces the forgotten
   * password, open sessions end, and the code is returned once to be handed
   * over. At sign-in with it, the holder must choose a new password.
   */
  async approvePasswordReset(requestId: string, actorId?: string) {
    const actor = await this.requireAdministrativeClinic(actorId);
    const request = await this.prisma.passwordResetRequest.findFirst({
      where: { id: requestId, status: 'PENDING', user: { clinicId: actor.clinicId, deletedAt: null } },
      include: { user: { select: { id: true, username: true, firstName: true, lastName: true, primaryRole: true } } },
    });
    if (!request) throw new NotFoundException('Demande introuvable ou déjà traitée.');
    if (request.user.id === actor.id || !this.canApproveReset(actor.primaryRole, request.user.primaryRole)) {
      throw new ForbiddenException(request.user.primaryRole === RoleSlug.ADMIN ? 'La demande d’un administrateur est approuvée par le Super Admin.' : 'Vous ne pouvez pas approuver cette demande.');
    }
    const code = generateTemporaryPassword();
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: request.user.id },
        data: await this.accessCodeData(code, 'RESET', actor.id),
      }),
      this.prisma.passwordResetRequest.update({ where: { id: request.id }, data: { status: 'APPROVED', decidedAt: now, decidedById: actor.id } }),
    ]);
    await this.revokeSessionsAfterReset(request.user.id, actor.id);
    return { id: request.id, username: request.user.username, name: `${request.user.firstName} ${request.user.lastName}`.trim(), generatedPassword: code };
  }

  async rejectPasswordReset(requestId: string, note: string | undefined, actorId?: string) {
    const actor = await this.requireAdministrativeClinic(actorId);
    const request = await this.prisma.passwordResetRequest.findFirst({
      where: { id: requestId, status: 'PENDING', user: { clinicId: actor.clinicId } },
      include: { user: { select: { id: true, primaryRole: true } } },
    });
    if (!request) throw new NotFoundException('Demande introuvable ou déjà traitée.');
    if (!this.canApproveReset(actor.primaryRole, request.user.primaryRole)) throw new ForbiddenException('Vous ne pouvez pas traiter cette demande.');
    return this.prisma.passwordResetRequest.update({ where: { id: request.id }, data: { status: 'REJECTED', decidedAt: new Date(), decidedById: actor.id, decisionNote: note?.trim() || null } });
  }

  private async revokeSessionsAfterReset(userId: string, actorId: string) {
    const now = new Date();
    await this.prisma.session.updateMany({ where: { userId, status: 'ACTIVE' }, data: { status: 'REVOKED', revokedAt: now, revocationReason: 'PASSWORD_RESET_BY_ADMIN', lastSeenAt: now } });
    await this.prisma.auditTrail.create({ data: { actorId, entity: 'USER', entityId: userId, action: 'UPDATE', after: { event: 'PASSWORD_RESET_BY_ADMIN', targetUserId: userId } } });
  }

  /** A password typed by an administrator is only temporary: a minimum strength is enough. */
  private assertAdministratorPassword(password: string) {
    if (password.length < 10 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
      throw new BadRequestException('Le mot de passe temporaire doit contenir au moins 10 caractères, dont une lettre et un chiffre.');
    }
  }

  private validateEmployeeSchedule(input: { shiftPattern?: string; rotationAnchorAt?: string; rotationDays?: number; permanentShiftEndTime?: string }) {
    if (input.rotationDays !== undefined && (!Number.isInteger(input.rotationDays) || Number(input.rotationDays) < 1 || Number(input.rotationDays) > 31)) {
      throw new BadRequestException('Le nombre de jours par phase doit être compris entre 1 et 31.');
    }
    if (input.shiftPattern === 'THREE_DAY_THREE_NIGHT_THREE_REST') {
      if (!input.rotationAnchorAt) throw new BadRequestException('La date du premier jour de rotation est obligatoire.');
      if (input.rotationDays === undefined) {
        throw new BadRequestException('Le nombre de jours par phase doit être compris entre 1 et 31.');
      }
    }
    if (input.shiftPattern === 'PERMANENT_DAY' && input.permanentShiftEndTime) {
      if (input.permanentShiftEndTime <= '07:30') {
        throw new BadRequestException('La sortie de permanence doit être postérieure à 07:30.');
      }
    }
  }

  private validateEmployeeIdentity(input: { phone?: string; dateOfBirth?: string }) {
    if (input.dateOfBirth) {
      const birth = new Date(`${input.dateOfBirth.slice(0, 10)}T00:00:00.000Z`);
      if (Number.isNaN(birth.getTime()) || birth > new Date()) throw new BadRequestException('La date de naissance est invalide.');
      const today = new Date();
      let age = today.getUTCFullYear() - birth.getUTCFullYear();
      const beforeBirthday = today.getUTCMonth() < birth.getUTCMonth() || (today.getUTCMonth() === birth.getUTCMonth() && today.getUTCDate() < birth.getUTCDate());
      if (beforeBirthday) age -= 1;
      if (age < 18) throw new BadRequestException('Un employé doit être âgé d’au moins 18 ans.');
    }
    if (input.phone) {
      const compact = input.phone.replace(/\s/g, '');
      if (!/^\+[1-9]\d{7,14}$/.test(compact)) throw new BadRequestException('Le téléphone doit être au format international, par exemple +243…');
      const rdc = compact.startsWith('+243') ? compact.slice(4) : null;
      if (rdc && (!/^\d{9}$/.test(rdc) || !['81', '82', '83', '84', '85', '89', '90', '91', '97', '98', '99'].includes(rdc.slice(0, 2)))) {
        throw new BadRequestException('Le numéro RDC doit contenir 9 chiffres et un préfixe mobile reconnu.');
      }
    }
  }

  /** Resolves the employee's effective rota at the moment of clock-in. The
   * returned window is stored on Attendance so reports do not change when a
   * manager later modifies the rotation. */
  async resolvePlannedShift(employee: { id: string; shiftPattern: string; rotationAnchorAt: Date | null; rotationDays: number; permanentShiftEndTime: string | null; permanentWorkDays?: string | null; clinicId: string | null }, now = new Date()) {
    const explicit = await this.prisma.shift.findFirst({
      where: { employeeId: employee.id, startAt: { lte: now }, endAt: { gte: now } },
      select: { id: true, startAt: true, endAt: true }, orderBy: { startAt: 'desc' },
    });
    if (explicit) return explicit;
    if (employee.shiftPattern === 'MANUAL' || !employee.clinicId) return null;
    const clinic = await this.prisma.clinic.findUnique({
      where: { id: employee.clinicId },
      select: { timezone: true, dayShiftStart: true, dayShiftEnd: true, nightShiftStart: true, nightShiftEnd: true },
    });
    if (!clinic) return null;
    const timezone = clinic.timezone || 'Africa/Lubumbashi';
    const dayStart = parseClockTime(clinic.dayShiftStart, '07:30');
    const dayEnd = parseClockTime(clinic.dayShiftEnd, '17:30');
    const nightStart = parseClockTime(clinic.nightShiftStart, '17:30');
    const nightEnd = parseClockTime(clinic.nightShiftEnd, '07:30');
    const localDay = clinicDate(now, timezone);
    const daySerial = clinicDaySerial(localDay);
    const minute = clinicMinuteOfDay(now, timezone);
    const dayStartMinute = dayStart.hour * 60 + dayStart.minute;
    const dayEndMinute = dayEnd.hour * 60 + dayEnd.minute;
    const nightStartMinute = nightStart.hour * 60 + nightStart.minute;
    const nightEndMinute = nightEnd.hour * 60 + nightEnd.minute;
    const window = (startDay: typeof localDay, start: { hour: number; minute: number }, endDay: typeof localDay, end: { hour: number; minute: number }) => ({
      id: null as string | null,
      startAt: clinicWallClockToUtc(startDay, start.hour, start.minute, timezone),
      endAt: clinicWallClockToUtc(endDay, end.hour, end.minute, timezone),
    });
    if (employee.shiftPattern === 'PERMANENT_DAY') {
      const permanentEnd = parseClockTime(employee.permanentShiftEndTime, `${String(dayEnd.hour).padStart(2, '0')}:${String(dayEnd.minute).padStart(2, '0')}`);
      const permanentEndMinute = permanentEnd.hour * 60 + permanentEnd.minute;
      return minute >= dayStartMinute && minute < permanentEndMinute && await worksPermanentDay(this.prisma, employee, daySerial)
        ? window(localDay, dayStart, localDay, permanentEnd)
        : null;
    }
    if (!employee.rotationAnchorAt) return null;
    const anchorSerial = clinicDaySerial(clinicDate(employee.rotationAnchorAt, timezone));
    const index = daySerial - anchorSerial;
    if (index < 0) return null;
    const phaseDays = Math.min(31, Math.max(1, employee.rotationDays || 3));
    const cycle = phaseDays * 3;
    const phase = ((index % cycle) + cycle) % cycle;
    const previous = (((index - 1) % cycle) + cycle) % cycle;
    if (phase < phaseDays && minute >= dayStartMinute && minute < dayEndMinute) {
      return window(localDay, dayStart, localDay, dayEnd);
    }
    const isNight = phase >= phaseDays && phase < phaseDays * 2;
    const previousNight = previous >= phaseDays && previous < phaseDays * 2;
    if ((isNight && minute >= nightStartMinute) || (previousNight && minute < nightEndMinute)) {
      const startsYesterday = minute < nightEndMinute;
      return window(
        clinicDateFromSerial(daySerial + (startsYesterday ? -1 : 0)), nightStart,
        clinicDateFromSerial(daySerial + (startsYesterday ? 0 : 1)), nightEnd,
      );
    }
    return null;
  }

  private async validateTenantAssignments(clinicId: string, input: { departmentId?: string | null; serviceUnitId?: string | null }) {
    const [department, serviceUnit] = await Promise.all([
      input.departmentId
        ? this.prisma.department.findFirst({ where: { id: input.departmentId, clinicId, deletedAt: null }, select: { id: true } })
        : Promise.resolve(null),
      input.serviceUnitId
        ? this.prisma.serviceUnit.findFirst({ where: { id: input.serviceUnitId, clinicId, active: true, deletedAt: null }, select: { id: true, departmentId: true } })
        : Promise.resolve(null),
    ]);
    if (input.departmentId && !department) throw new BadRequestException('Le département sélectionné ne fait pas partie de votre établissement.');
    if (input.serviceUnitId && !serviceUnit) throw new BadRequestException('L’unité de service sélectionnée ne fait pas partie de votre établissement ou est inactive.');
    if (input.departmentId && serviceUnit && serviceUnit.departmentId !== input.departmentId) {
      throw new BadRequestException('L’unité de service sélectionnée ne correspond pas au département choisi.');
    }
  }

  /**
   * Doctors' "Spécialité" comes from the establishment's list (stored as its
   * label, so every document keeps printing it). A legacy free-text value is
   * kept untouched until someone changes it.
   */
  private resolveSpecialty(role: RoleSlug | null | undefined, value: string | null | undefined, current?: string | null, required = false) {
    const text = value?.trim() || null;
    if (!role || !SPECIALTY_ROLES.has(role)) return text;
    if (!text) {
      if (required) throw new BadRequestException('Choisissez la spécialité du médecin dans la liste.');
      return null;
    }
    if (current && text === current) return text;
    const found = findSpecialty(text);
    if (!found) throw new BadRequestException(`Spécialité inconnue : « ${text} ». Choisissez-la dans la liste.`);
    return found.label;
  }

  async create(dto: CreateUserDto, creatorId?: string) {
    if (dto.primaryRole === RoleSlug.DEV) {
      throw new BadRequestException('Le rôle DEV ne peut être créé que par le provisionnement local sécurisé.');
    }
    this.validateEmployeeSchedule(dto);
    this.validateEmployeeIdentity(dto);
    const creator = await this.requireAdminClinic(creatorId);
    const primaryRole = await this.resolvePrimaryRole(dto, creator.clinicId);
    if (!isStaffRole(primaryRole)) {
      throw new ForbiddenException('Un administrateur peut créer uniquement du personnel opérationnel de son établissement.');
    }
    await this.validateTenantAssignments(creator.clinicId, dto);
    const clinic = await this.prisma.clinic.findFirst({
      where: { id: creator.clinicId, deletedAt: null, status: 'ACTIVE' },
      select: { name: true, brandDisplayName: true },
    });
    if (!clinic) throw new ForbiddenException('Établissement inactif ou introuvable. La création de personnel est bloquée.');
    // The initial password is random and shown once to the administrator. It
    // only opens the forced change screen at the first sign-in.
    if (dto.password) this.assertAdministratorPassword(dto.password);
    const generatedPassword = dto.password ? undefined : generateTemporaryPassword();
    const passwordHash = await bcrypt.hash(dto.password || generatedPassword!, 12);
    const employeeDetails = {
      gender: dto.gender ?? null,
      dateOfBirth: dto.dateOfBirth ? new Date(dto.dateOfBirth) : null,
      position: dto.position ?? primaryRole,
      employeeNumber: dto.employeeNumber ?? null,
      departmentId: dto.departmentId ?? null,
      serviceUnitId: dto.serviceUnitId ?? null,
      shiftPattern: dto.shiftPattern ?? 'MANUAL',
      rotationAnchorAt: dto.rotationAnchorAt ? new Date(dto.rotationAnchorAt) : null,
      // The rota is evaluated at access time; explicit Shift rows remain exceptional overrides.
      rotationDays: dto.rotationDays ?? 3,
      permanentShiftEndTime: dto.permanentShiftEndTime ?? '17:30', permanentWorkDays: workDaysInput(dto.permanentWorkDays),
    };

    try {
      const user = await this.prisma.user.create({
        data: {
          email: dto.email.toLowerCase(),
          username: dto.username.toLowerCase(),
          displayName: dto.displayName,
          firstName: dto.firstName,
          lastName: dto.lastName,
          passwordHash,
          mustChangePassword: true,
          temporaryPasswordExpiresAt: null,
          ...(generatedPassword ? { temporaryCodeCipher: sealAccessCode(generatedPassword), temporaryCodeReason: 'NEW_ACCOUNT', temporaryCodeIssuedAt: new Date(), temporaryCodeIssuedById: creator.id } : {}),
          primaryRole,
          clinicId: creator.clinicId,

          specialty: this.resolveSpecialty(primaryRole, dto.specialty, null, true),
          phone: dto.phone ?? null,
          whatsappUrl: dto.whatsappUrl ?? null,
          facebookUrl: dto.facebookUrl ?? null,
          instagramUrl: dto.instagramUrl ?? null,
          linkedinUrl: dto.linkedinUrl ?? null,

          nationality: dto.nationality ?? null,
          addressCountry: dto.addressCountry ?? null,
          addressProvince: dto.addressProvince ?? null,
          addressCity: dto.addressCity ?? null,
          addressNeighborhood: dto.addressNeighborhood ?? null,
          addressStreet: dto.addressStreet ?? null,

          bio: dto.bio ?? null,

          status: dto.status ?? 'ACTIVE',
          Employee: {
            create: {
              // The User and Employee are created atomically by Prisma.  Their
              // tenant id is written from the authenticated ADMIN, never from
              // the browser payload.
              clinicId: creator.clinicId,
              firstName: dto.firstName,
              lastName: dto.lastName,
              hireDate: new Date(),
              status: 'ACTIVE',
              ...employeeDetails,
              contracts:
                dto.salary || dto.contractType || dto.salaryFrequency
                  ? {
                      create: {
                        type: (dto.contractType as any) ?? 'PERMANENT',
                        startDate: new Date(),
                        salary: dto.salary ?? null,
                        frequency: dto.salaryFrequency ?? 'MONTHLY',
                      },
                    }
                  : undefined,
              shifts:
                dto.shiftStartAt && dto.shiftEndAt
                  ? {
                      create: {
                        startAt: new Date(dto.shiftStartAt),
                        endAt: new Date(dto.shiftEndAt),
                        type: (dto.shiftType as any) ?? 'DAY',
                      },
                    }
                  : undefined,
            },
          },
        },
        include: {
          Employee: {
            include: {
              department: true,
              serviceUnit: true,
              contracts: { where: { active: true }, orderBy: { createdAt: 'desc' }, take: 1 },
              shifts: { orderBy: { startAt: 'desc' }, take: 5 },
            },
          },
          staff: { include: { service: true } },
          serviceResponsabilites: { include: { service: true } },
          // CORRIGÉ : "ties" au lieu de "tes"
          departmentResponsibilities: { include: { department: true } },
        },
      });
      await this.prisma.auditTrail.create({
        data: {
          actorId: creator.id,
          entity: 'USER',
          entityId: user.id,
          action: 'CREATE',
          after: { event: 'STAFF_CREATED', clinicId: creator.clinicId, targetUserId: user.id, role: primaryRole },
        },
      });
      return generatedPassword ? { ...user, generatedPassword } : user;
    } catch (error: any) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        const target = Array.isArray(error.meta?.target) ? error.meta.target : [];
        if (target.includes('username')) {
          throw new BadRequestException('Le nom d\'utilisateur existe déjà. Choisissez-en un autre.');
        }
        if (target.includes('email')) {
          throw new BadRequestException('L\'email existe déjà. Choisissez-en un autre.');
        }
      }
      throw error;
    }
  }

  /** Institutional hierarchy: SUPER_ADMIN → ADMIN.  This is intentionally a
   * dedicated workflow, not a permissive variant of POST /users. */
  async createAdmin(dto: CreateUserDto, creatorId?: string) {
    const creator = await this.requireSuperAdminClinic(creatorId);
    if (dto.primaryRole && dto.primaryRole !== RoleSlug.ADMIN) {
      throw new ForbiddenException('Un Super Admin ne peut créer ici qu’un compte ADMIN.');
    }
    this.validateEmployeeIdentity(dto);
    const email = dto.email.trim().toLowerCase();
    const username = dto.username.trim().toLowerCase();
    const displayName = dto.displayName.trim() || `${dto.firstName.trim()} ${dto.lastName.trim()}`.trim();
    const clinic = await this.prisma.clinic.findFirst({ where: { id: creator.clinicId, deletedAt: null, status: 'ACTIVE' }, select: { name: true, brandDisplayName: true } });
    if (!clinic) throw new ForbiddenException('Établissement inactif ou introuvable. La création d’administrateur est bloquée.');
    if (dto.password) this.assertAdministratorPassword(dto.password);
    const generatedPassword = dto.password ? undefined : generateTemporaryPassword();
    const passwordHash = await bcrypt.hash(dto.password || generatedPassword!, 12);

    try {
      return await this.prisma.$transaction(async (tx) => {
        const role = await tx.role.upsert({
          where: { slug: RoleSlug.ADMIN },
          create: { slug: RoleSlug.ADMIN, name: 'Administrateur établissement', description: 'Administre le personnel et les paramètres de son établissement.' },
          update: {},
        });
        const user = await tx.user.create({
          data: {
            email,
            username,
            displayName,
            firstName: dto.firstName.trim(),
            lastName: dto.lastName.trim(),
            passwordHash,
            // A password chosen for the administrator is final; only a 6-digit code must be replaced.
            mustChangePassword: Boolean(generatedPassword),
            temporaryPasswordExpiresAt: null,
            ...(generatedPassword ? { temporaryCodeCipher: sealAccessCode(generatedPassword), temporaryCodeReason: 'NEW_ACCOUNT', temporaryCodeIssuedAt: new Date(), temporaryCodeIssuedById: creator.id } : {}),
            primaryRole: RoleSlug.ADMIN,
            clinicId: creator.clinicId,
            phone: dto.phone ?? null,
            nationality: dto.nationality ?? null,
            roles: { create: { roleId: role.id, active: true } },
          },
          select: { id: true, email: true, username: true, displayName: true, primaryRole: true, clinicId: true, createdAt: true },
        });
        await tx.auditTrail.create({
          data: {
            actorId: creator.id,
            entity: 'USER',
            entityId: user.id,
            action: 'CREATE',
            after: { event: 'ADMIN_CREATED', clinicId: creator.clinicId, targetUserId: user.id, role: RoleSlug.ADMIN },
          },
        });
        return generatedPassword ? { ...user, generatedPassword } : user;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new BadRequestException('Cet e-mail ou ce nom d’utilisateur est déjà utilisé.');
      }
      throw error;
    }
  }

  async findAll(actorId?: string) {
    const actor = await this.requireAdministrativeClinic(actorId);
    return this.prisma.user.findMany({
      // DEV is an installation account, never a member of the hospital staff
      // directory and must not appear in any administrative list or export.
      where: { deletedAt: null, clinicId: actor.clinicId, primaryRole: { not: RoleSlug.DEV } },
      select: {
        id: true,
        email: true,
        username: true,
        displayName: true,
        firstName: true,
        lastName: true,
        primaryRole: true,
        specialty: true,
        profilePhotoUrl: true,
        phone: true,
        nationality: true,
        addressCountry: true,
        addressProvince: true,
        addressCity: true,
        addressNeighborhood: true,
        addressStreet: true,
        bio: true,
        status: true,
        lastLoginAt: true,
        Session: {
          select: { createdAt: true, lastSeenAt: true, status: true },
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
        createdAt: true,
        Employee: {
          include: {
            department: true,
            serviceUnit: true,
            contracts: { where: { active: true }, orderBy: { createdAt: 'desc' }, take: 1 },
            shifts: { orderBy: { startAt: 'desc' }, take: 5 },
          },
        },
        staff: {
          where: { actif: true },
          include: { service: true },
        },
        serviceResponsabilites: {
          where: { actif: true },
          include: { service: true },
        },
        // CORRIGÉ : "ties" au lieu de "tes"
        departmentResponsibilities: {
          where: { actif: true },
          include: { department: true },
        },
      },
      orderBy: [{ primaryRole: 'asc' }, { displayName: 'asc' }],
    });
  }

  async findContactsForRole(
  role?: RoleSlug | 'PATIENT',
  userId?: string,
) {
  // Le portail patient utilise son propre mécanisme de résolution
  // de l'équipe de soins, déjà tenant-scoped.
  if (role === 'PATIENT') {
    return this.decorateContactsByActivity(
      userId,
      await this.findPatientCareTeamContacts(userId),
    );
  }

  // Résoudre le tenant exclusivement depuis l'utilisateur authentifié.
  // On ne fait jamais confiance à un clinicId fourni par le client.
  const actor = await this.requireActiveClinicUser(userId);
  const clinicId = actor.clinicId;

  type ContactRole = RoleSlug | 'PATIENT';

  const staffRoles: RoleSlug[] = [
    RoleSlug.RECEPTIONIST,
    RoleSlug.NURSE,
    RoleSlug.PHYSICIAN,
    RoleSlug.LAB_MANAGER,
    RoleSlug.LAB_TECHNICIAN,
    RoleSlug.RADIOLOGIST, RoleSlug.RADIOLOGY_TECHNICIAN,
    RoleSlug.PHARMACIST,
    RoleSlug.CASHIER,
    RoleSlug.FINANCE,
  ];

  const allowedRolesByRole: Partial<
    Record<RoleSlug | 'PATIENT', ContactRole[]>
  > = {
    // SUPER_ADMIN communique uniquement avec les ADMIN
    // de son propre établissement.
    SUPER_ADMIN: ['ADMIN'],

    // ADMIN peut communiquer avec le personnel,
    // mais pas directement avec les patients.
    ADMIN: [
      'SUPER_ADMIN',
      'RECEPTIONIST',
      'NURSE',
      'PHYSICIAN',
      'LAB_MANAGER',
      'LAB_TECHNICIAN',
      'RADIOLOGIST', 'RADIOLOGY_TECHNICIAN',
      'PHARMACIST',
      'CASHIER',
      'FINANCE',
    ],

    // Le personnel opérationnel peut collaborer
    // avec le personnel autorisé de la même clinique.
    RECEPTIONIST: staffRoles,
    NURSE: staffRoles,
    PHYSICIAN: staffRoles,
    LAB_TECHNICIAN: staffRoles,
    LAB_MANAGER: staffRoles,
    RADIOLOGIST: staffRoles, RADIOLOGY_TECHNICIAN: staffRoles,
    PHARMACIST: staffRoles,
    CASHIER: staffRoles,

    // Finance collabore avec le personnel et l'administration.
    FINANCE: [...staffRoles, RoleSlug.ADMIN],

    PATIENT: [
      'RECEPTIONIST',
      'NURSE',
      'PHYSICIAN',
      'CASHIER',
    ],
  };

  const allowedRoles = role
    ? allowedRolesByRole[role] || []
    : [];

  const permittedStaffRoles = allowedRoles.filter(
    (allowedRole): allowedRole is RoleSlug =>
      allowedRole !== 'PATIENT',
  );

  const includePatients = allowedRoles.includes('PATIENT');

  // ------------------------------------------------------------------
  // PERSONNEL
  // ------------------------------------------------------------------
  // Frontière tenant explicite :
  // un utilisateur de la clinique A ne peut voir que le personnel A.
  const staff = permittedStaffRoles.length
    ? await this.prisma.user.findMany({
        where: {
          clinicId,
          deletedAt: null,
          status: 'ACTIVE',
          primaryRole: {
            in: permittedStaffRoles,
          },
          id: {
            not: actor.id,
          },
        },
        select: {
          id: true,
          displayName: true,
          firstName: true,
          lastName: true,
          primaryRole: true,
          specialty: true,
          phone: true,
          email: true,
        },
        orderBy: [
          { primaryRole: 'asc' },
          { displayName: 'asc' },
        ],
      })
    : [];

  // ------------------------------------------------------------------
  // PATIENTS
  // ------------------------------------------------------------------
  // Même frontière tenant explicite pour les patients.
  const patients = includePatients
    ? await this.prisma.patient.findMany({
        where: {
          clinicId,
          deletedAt: null,

          ...(role === 'NURSE'
            ? {
                OR: [
                  {
                    workflowStatus:
                      PatientWorkflowStatus.EN_ATTENTE_INFIRMERIE,
                  },
                  {
                    priority: {
                      in: [
                        'URGENT',
                        'URGENCE',
                        'HIGH',
                        'HAUTE',
                        'CRITICAL',
                        'CRITIQUE',
                        'PRIORITAIRE',
                      ],
                      mode: 'insensitive',
                    },
                  },
                ],
              }
            : {}),
        },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          middleName: true,
          phone: true,
          email: true,
          portalUserId: true,
          workflowStatus: true,
          priority: true,
        },
        orderBy: [
          { lastName: 'asc' },
          { firstName: 'asc' },
        ],
        take: 100,
      })
    : [];

  let contacts = [
    ...staff.map((user) => ({
      id: user.id,
      type: 'USER',
      name:
        user.displayName ||
        `${user.firstName} ${user.lastName}`.trim(),
      role: user.primaryRole,
      subtitle:
        user.specialty ||
        this.labelRole(user.primaryRole),
      phone: user.phone,
      email: user.email,
    })),

    ...patients
      .filter((patient) => Boolean(patient.portalUserId))
      .map((patient) => ({
        id: patient.portalUserId!,
        patientId: patient.id,
        type: 'PATIENT',
        name: [
          patient.firstName,
          patient.middleName,
          patient.lastName,
        ]
          .filter(Boolean)
          .join(' '),
        role: 'PATIENT',
        subtitle: patient.priority
          ? `Cas ${patient.priority}`
          : patient.workflowStatus,
        phone: patient.phone,
        email: patient.email,
      })),
  ];

  // Les patients liés au parcours de soins restent dans le même tenant que
  // l'utilisateur authentifié ; `clinicId` ne provient jamais du client.
  if (
    userId &&
    role &&
    !['ADMIN', 'SUPER_ADMIN'].includes(String(role))
  ) {
    const carePatients =
      await this.findPatientsForStaffContact(
        userId,
        role,
        clinicId,
      );

    contacts = [
      ...contacts,
      ...carePatients.filter(
        (candidate) =>
          !contacts.some(
            (contact) => contact.id === candidate.id,
          ),
      ),
    ];
  }

  return this.decorateContactsByActivity(
    userId,
    contacts,
  );
}

  private async findPatientsForStaffContact(
    userId: string,
    role: RoleSlug,
    clinicId: string,
  ) {
    const whereByRole: Record<string, any> = {
      RECEPTIONIST: { receptionistId: userId },
      PHYSICIAN: {
        OR: [
          { consultations: { some: { providerId: userId, clinicId, deletedAt: null } } },
          { hospitalizations: { some: { physicianId: userId, clinicId, deletedAt: null } } },
        ],
      },
      NURSE: {
        OR: [
          { hospitalizations: { some: { nurseInChargeId: userId, clinicId, deletedAt: null } } },
          {
            hospitalizations: {
              some: {
                clinicId,
                deletedAt: null,
                nurseAssignments: { some: { nurseId: userId, releasedAt: null } },
              },
            },
          },
        ],
      },
      CASHIER: {
        invoices: { some: { clinicId, deletedAt: null, payments: { some: { paidById: userId, clinicId, deletedAt: null } } } },
      },
      LAB_MANAGER: { labRequests: { some: { clinicId, deletedAt: null } } },
      LAB_TECHNICIAN: { labRequests: { some: { clinicId, deletedAt: null, items: { some: { assignedToId: userId } } } } },
      RADIOLOGIST: { imagingRequests: { some: { clinicId, deletedAt: null } } }, RADIOLOGY_TECHNICIAN: { imagingRequests: { some: { clinicId, deletedAt: null } } },
    };
    const relation = whereByRole[String(role)];
    if (!relation) return [];
    const patients = await this.prisma.patient.findMany({
      where: { clinicId, deletedAt: null, ...relation },
      select: { id: true, firstName: true, middleName: true, lastName: true, email: true, phone: true, portalUserId: true, workflowStatus: true, priority: true },
      orderBy: { updatedAt: 'desc' },
      take: 100,
    });
    return patients
      .filter((patient) => Boolean(patient.portalUserId))
      .map((patient) => ({
        id: patient.portalUserId!,
        patientId: patient.id,
        type: 'PATIENT' as const,
        name: [patient.firstName, patient.middleName, patient.lastName].filter(Boolean).join(' '),
        role: 'PATIENT',
        subtitle: patient.priority ? `Suivi ${patient.priority}` : 'Patient suivi',
        phone: patient.phone,
        email: patient.email,
      }));
  }

  async getPatientClinicBranding(userId: string) {
    if (!userId) {
      throw new ForbiddenException('Utilisateur authentifié requis.');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        clinicId: true,
        primaryRole: true,
        status: true,
        deletedAt: true,
      },
    });

    if (!user || user.deletedAt || user.status !== 'ACTIVE') {
      throw new ForbiddenException('Compte patient actif requis.');
    }

    if (user.primaryRole !== RoleSlug.PATIENT) {
      throw new ForbiddenException('Le compte patient n’est pas autorisé à consulter l’identité de l’établissement.');
    }

    const patient = await this.prisma.patient.findFirst({
      where: {
        portalUserId: user.id,
        clinicId: user.clinicId,
        deletedAt: null,
      },
      select: { id: true, clinicId: true },
    });

    if (!patient || !patient.clinicId || patient.clinicId !== user.clinicId) {
      throw new ForbiddenException('Le compte patient n’est pas liée à un établissement valide.');
    }

    const clinic = await this.prisma.clinic.findFirst({
      where: { id: patient.clinicId, deletedAt: null },
      select: { id: true, name: true, brandDisplayName: true, legalName: true },
    });

    if (!clinic) {
      throw new ForbiddenException('Établissement introuvable ou archivé.');
    }

    return clinic;
  }

  async isDirectMessagingAllowed(senderId: string, recipientId: string) {
    if (senderId === recipientId) return false;

    const [sender, recipient] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: senderId },
        select: {
          primaryRole: true,
          clinicId: true,
          status: true,
          deletedAt: true,
        },
      }),
      this.prisma.user.findUnique({
        where: { id: recipientId },
        select: {
          primaryRole: true,
          clinicId: true,
          status: true,
          deletedAt: true,
        },
      }),
    ]);

    if (!sender || !recipient) return false;

    // Messaging is only available to active, non-deleted clinic users.
    if (
      sender.status !== 'ACTIVE' ||
      recipient.status !== 'ACTIVE' ||
      sender.deletedAt !== null ||
      recipient.deletedAt !== null
    ) {
      return false;
    }

    // Platform accounts (for example DEV) do not belong to a clinic and
    // must never participate in ordinary clinical messaging.
    if (!sender.clinicId || !recipient.clinicId) {
      return false;
    }

    // Hard tenant boundary: direct messaging never crosses clinics.
    if (sender.clinicId !== recipient.clinicId) {
      return false;
    }

    const senderRole = String(sender.primaryRole || '');
    const recipientRole = String(recipient.primaryRole || '');

    // SUPER_ADMIN may communicate only with ADMIN users
    // from the same clinic. The clinic boundary was enforced above.
    if (senderRole === 'SUPER_ADMIN') {
      return recipientRole === 'ADMIN';
    }

    if (recipientRole === 'SUPER_ADMIN') {
      return senderRole === 'ADMIN';
    }

    // ADMIN may collaborate with clinic staff, but never directly
    // with patient accounts.
    if (senderRole === 'ADMIN') {
      return recipientRole !== 'PATIENT';
    }

    if (recipientRole === 'ADMIN') {
      return senderRole !== 'PATIENT';
    }

    // Patients may communicate only with members of their care team.
    if (senderRole === 'PATIENT' || recipientRole === 'PATIENT') {
      const patientUserId =
        senderRole === 'PATIENT' ? senderId : recipientId;

      const staffUserId =
        senderRole === 'PATIENT' ? recipientId : senderId;

      const careTeam =
        await this.findPatientCareTeamContacts(patientUserId);

      return careTeam.some((contact) => contact.id === staffUserId);
    }

    // Operational staff may communicate with other operational staff,
    // but only inside the same clinic because the tenant boundary
    // has already been enforced above.
    return true;
  }

  private async decorateContactsByActivity<T extends { id: string }>(
  userId: string | undefined,
  contacts: T[],
) {
  if (!userId || contacts.length === 0) return contacts;

  const user = await this.prisma.user.findUnique({
    where: { id: userId },
    select: {
      clinicId: true,
      status: true,
      deletedAt: true,
    },
  });

  // Platform, inactive or deleted users must not obtain
  // clinic messaging activity.
  if (
    !user ||
    user.status !== 'ACTIVE' ||
    user.deletedAt !== null ||
    !user.clinicId
  ) {
    return contacts;
  }

  const clinicId = user.clinicId;

  const contactIds = [
    ...new Set(
      contacts
        .map((contact) => contact.id)
        .filter((id) => id !== userId),
    ),
  ];

  if (!contactIds.length) return contacts;

  const messages = await this.prisma.chatMessage.findMany({
    where: {
      clinicId,
      deletedAt: null,
      OR: [
        {
          senderId: userId,
          recipientId: { in: contactIds },
        },
        {
          senderId: { in: contactIds },
          recipientId: userId,
        },
      ],
    },
    select: {
      senderId: true,
      recipientId: true,
      text: true,
      kind: true,
      createdAt: true,
      status: true,
    },
    orderBy: {
      createdAt: 'desc',
    },
    take: 1000,
  });

  const summaries = new Map<
    string,
    {
      lastMessageAt?: Date;
      lastMessagePreview?: string;
      unreadCount: number;
    }
  >();

  for (const message of messages) {
    const contactId =
      message.senderId === userId
        ? message.recipientId
        : message.senderId;

    const summary = summaries.get(contactId) || {
      unreadCount: 0,
    };

    if (!summary.lastMessageAt) {
      summary.lastMessageAt = message.createdAt;
      const mediaPreview = {
        VOICE: 'Message vocal',
        PHOTO: 'Photo',
        IMAGING: 'Imagerie médicale',
      } as const;
      summary.lastMessagePreview = (message.text.trim() || mediaPreview[message.kind as keyof typeof mediaPreview] || 'Message').slice(0, 120);
    }

    if (
      message.recipientId === userId &&
      message.status !== 'READ'
    ) {
      summary.unreadCount += 1;
    }

    summaries.set(contactId, summary);
  }

  return contacts
    .map((contact) => ({
      ...contact,
      ...(summaries.get(contact.id) || {
        unreadCount: 0,
      }),
    }))
    .sort(
      (left, right) =>
        Number(new Date((right as any).lastMessageAt || 0)) -
          Number(new Date((left as any).lastMessageAt || 0)) ||
        0,
    );
}

  private async findPatientCareTeamContacts(userId?: string) {
  if (!userId) return [];

  // Resolve the patient's tenant from the authenticated user account.
  const portalUser = await this.prisma.user.findUnique({
    where: { id: userId },
    select: {
      clinicId: true,
      primaryRole: true,
      status: true,
      deletedAt: true,
    },
  });

  if (
    !portalUser ||
    portalUser.status !== 'ACTIVE' ||
    portalUser.deletedAt !== null ||
    portalUser.primaryRole !== RoleSlug.PATIENT ||
    !portalUser.clinicId
  ) {
    return [];
  }

  const clinicId = portalUser.clinicId;

  // The patient record must belong to exactly the same clinic
  // as the authenticated patient portal account.
  const patient = await this.prisma.patient.findFirst({
    where: {
      clinicId,
      deletedAt: null,
      portalUserId: userId,
    },
    select: {
      receptionistId: true,
      consultations: {
        where: {
          clinicId,
        },
        select: {
          providerId: true,
        },
      },
      hospitalizations: {
        where: {
          clinicId,
          deletedAt: null,
        },
        select: {
          physicianId: true,
          nurseInChargeId: true,
          nurseAssignments: {
            where: {
              releasedAt: null,
            },
            select: {
              nurseId: true,
            },
          },
        },
      },
      labRequests: {
        where: {
          clinicId,
          deletedAt: null,
        },
        select: {
          id: true,
        },
      },
      imagingRequests: {
        where: {
          clinicId,
          deletedAt: null,
        },
        select: {
          id: true,
        },
      },
      invoices: {
        where: {
          clinicId,
          deletedAt: null,
        },
        select: {
          issuedById: true,
          payments: {
            select: {
              paidById: true,
            },
          },
        },
      },
    },
  });

  if (!patient) return [];

  const contactIds = new Set<string>();

  if (patient.receptionistId) {
    contactIds.add(patient.receptionistId);
  }

  patient.consultations.forEach((item) => {
    if (item.providerId) {
      contactIds.add(item.providerId);
    }
  });

  patient.hospitalizations.forEach((stay) => {
    if (stay.physicianId) {
      contactIds.add(stay.physicianId);
    }

    if (stay.nurseInChargeId) {
      contactIds.add(stay.nurseInChargeId);
    }

    stay.nurseAssignments.forEach((assignment) => {
      contactIds.add(assignment.nurseId);
    });
  });

  patient.invoices.forEach((invoice) => {
    if (invoice.issuedById) {
      contactIds.add(invoice.issuedById);
    }

    invoice.payments.forEach((payment) => {
      if (payment.paidById) {
        contactIds.add(payment.paidById);
      }
    });
  });

  const conditionalRoles: RoleSlug[] = [];

  if (patient.labRequests.length) {
    conditionalRoles.push(RoleSlug.LAB_MANAGER);
  }

  if (patient.imagingRequests.length) {
    conditionalRoles.push(RoleSlug.RADIOLOGIST, RoleSlug.RADIOLOGY_TECHNICIAN);
  }

  if (contactIds.size === 0 && conditionalRoles.length === 0) {
    return [];
  }

  const users = await this.prisma.user.findMany({
    where: {
      clinicId,
      deletedAt: null,
      status: 'ACTIVE',
      id: {
        not: userId,
      },
      OR: [
        ...(contactIds.size
          ? [
              {
                id: {
                  in: [...contactIds],
                },
              },
            ]
          : []),
        ...(conditionalRoles.length
          ? [
              {
                primaryRole: {
                  in: conditionalRoles,
                },
              },
            ]
          : []),
      ],
    },
    select: {
      id: true,
      displayName: true,
      firstName: true,
      lastName: true,
      primaryRole: true,
      specialty: true,
      phone: true,
      email: true,
    },
    orderBy: [
      {
        primaryRole: 'asc',
      },
      {
        displayName: 'asc',
      },
    ],
  });

  return users.map((user) => ({
    id: user.id,
    type: 'USER' as const,
    name:
      user.displayName ||
      `${user.firstName} ${user.lastName}`.trim(),
    role: user.primaryRole || 'USER',
    subtitle:
      user.specialty ||
      this.labelRole(user.primaryRole),
    phone: user.phone,
    email: user.email,
  }));
}

  private labelRole(role?: RoleSlug | 'PATIENT' | null) {
    const labels: Partial<Record<RoleSlug | 'PATIENT', string>> = {
      RECEPTIONIST: 'Reception',
      NURSE: 'Infirmier',
      PHYSICIAN: 'Medecin',
      LAB_TECHNICIAN: 'Laboratoire',
      LAB_MANAGER: 'Responsable laboratoire',
      RADIOLOGIST: 'Radiologie', RADIOLOGY_TECHNICIAN: 'Radiologie',
      PHARMACIST: 'Pharmacie',
      CASHIER: 'Caisse',
      FINANCE: 'Finance',
      PATIENT: 'Patient',
      ADMIN: 'Administration',
      SUPER_ADMIN: 'Administration',
    };

    return role ? labels[role] || role : 'Contact';
  }

  async findOne(id: string, actorId?: string) {
    const target = actorId
      ? (await this.requireSameClinicUser(id, actorId)).target
      : await this.prisma.user.findUnique({ where: { id } });
    const user = await this.prisma.user.findUnique({
      where: { id: target.id },
    });

    return user;
  }

  async update(id: string, dto: UpdateUserDto, actorId?: string) {
    const { actor } = await this.requireSameClinicUser(id, actorId);
    if (dto.primaryRole === RoleSlug.DEV) {
      throw new BadRequestException('Le rôle DEV ne peut pas être attribué depuis l’administration.');
    }
    this.validateEmployeeSchedule(dto);
    this.validateEmployeeIdentity(dto);
    const data: any = { ...dto };
    const employeeData: any = {};
    const contractData: any = {};

    if (dto.departmentId !== undefined || dto.primaryRole !== undefined || dto.isResponsible !== undefined || dto.isDepartmentResponsible !== undefined) {
      const existing = await this.prisma.user.findUnique({
        where: { id },
        select: { primaryRole: true, Employee: { select: { departmentId: true }, take: 1 } },
      });
      data.primaryRole = await this.resolvePrimaryRole({
        primaryRole: dto.primaryRole || existing?.primaryRole || RoleSlug.NURSE,
        departmentId: dto.departmentId !== undefined ? dto.departmentId || undefined : existing?.Employee?.[0]?.departmentId,
        isResponsible: dto.isResponsible,
        isDepartmentResponsible: dto.isDepartmentResponsible,
      }, actor.clinicId);
      if (!isStaffRole(data.primaryRole)) {
        throw new ForbiddenException('Le rôle cible doit rester un rôle opérationnel de votre établissement.');
      }
    }

    if (dto.specialty !== undefined || dto.primaryRole !== undefined) {
      const current = await this.prisma.user.findUnique({ where: { id }, select: { primaryRole: true, specialty: true } });
      const role = (data.primaryRole ?? current?.primaryRole) as RoleSlug | undefined;
      const value = dto.specialty !== undefined ? dto.specialty : current?.specialty;
      data.specialty = this.resolveSpecialty(role, value, current?.specialty, SPECIALTY_ROLES.has(String(role)));
    }

    let passwordReset = false;
    if (dto.password) {
      // An administrator-set password is temporary: the holder must replace it
      // at the next sign-in, and their open sessions end now.
      this.assertAdministratorPassword(dto.password);
      data.passwordHash = await bcrypt.hash(dto.password, 12);
      // Staff must replace it; an administrator or Super Admin keeps the password chosen for them.
      const targetRole = data.primaryRole ?? (await this.prisma.user.findUnique({ where: { id }, select: { primaryRole: true } }))?.primaryRole;
      data.mustChangePassword = !(targetRole === RoleSlug.ADMIN || targetRole === RoleSlug.SUPER_ADMIN);
      data.temporaryPasswordExpiresAt = null;
      data.temporaryPasswordAttempts = 0;
      data.temporaryCodeCipher = null;
      data.temporaryCodeReason = null;
      passwordReset = true;
      delete data.password;
    }

    for (const key of [
      'clinicId',
      'gender',
      'dateOfBirth',
      'position',
      'employeeNumber',
      'departmentId',
      'serviceUnitId',
      'isResponsible',
      'isDepartmentResponsible',
      'contractType',
      'salary',
      'salaryFrequency',
      'shiftStartAt',
      'shiftEndAt',
      'shiftType',
      'shiftPattern', 'rotationAnchorAt',
      'rotationDays',
      'permanentShiftEndTime', 'permanentWorkDays',
    ]) {
      delete data[key];
    }

    if (dto.gender !== undefined) employeeData.gender = dto.gender;
    if (dto.dateOfBirth !== undefined) employeeData.dateOfBirth = dto.dateOfBirth ? new Date(dto.dateOfBirth) : null;
    if (dto.position !== undefined) employeeData.position = dto.position;
    if (dto.employeeNumber !== undefined) employeeData.employeeNumber = dto.employeeNumber;
    if (dto.departmentId !== undefined) employeeData.departmentId = dto.departmentId || null;
    if (dto.serviceUnitId !== undefined) employeeData.serviceUnitId = dto.serviceUnitId || null;
    if (dto.shiftPattern !== undefined) employeeData.shiftPattern = dto.shiftPattern;
    if (dto.rotationAnchorAt !== undefined) employeeData.rotationAnchorAt = dto.rotationAnchorAt ? new Date(dto.rotationAnchorAt) : null;
    if (dto.rotationDays !== undefined) employeeData.rotationDays = dto.rotationDays;
    if (dto.permanentShiftEndTime !== undefined) employeeData.permanentShiftEndTime = dto.permanentShiftEndTime; if (dto.permanentWorkDays !== undefined) employeeData.permanentWorkDays = workDaysInput(dto.permanentWorkDays);
    if (dto.salary !== undefined) contractData.salary = dto.salary;
    if (dto.salaryFrequency !== undefined) contractData.frequency = dto.salaryFrequency;
    if (dto.contractType !== undefined) contractData.type = dto.contractType as any;

    await this.validateTenantAssignments(actor.clinicId, {
      departmentId: dto.departmentId,
      serviceUnitId: dto.serviceUnitId,
    });

    if (data.email) data.email = data.email.toLowerCase();
    if (data.username) data.username = data.username.toLowerCase();

    const user = await this.prisma.user.update({
      where: { id },
      data,
      include: { Employee: { include: { contracts: { where: { active: true }, take: 1 } } } },
    });

    if (Object.keys(employeeData).length || Object.keys(contractData).length) {
      const employee = user.Employee[0]
        ? await this.prisma.employee.update({
            where: { id: user.Employee[0].id },
            data: {
              ...employeeData,
              clinicId: actor.clinicId,
              firstName: data.firstName ?? user.firstName,
              lastName: data.lastName ?? user.lastName,
            },
          })
        : await this.prisma.employee.create({
            data: {
              userId: id,
              clinicId: actor.clinicId,
              firstName: data.firstName ?? user.firstName,
              lastName: data.lastName ?? user.lastName,
              hireDate: new Date(),
              ...employeeData,
            },
          });

      if (Object.keys(contractData).length) {
        const activeContract = user.Employee[0]?.contracts?.[0];
        if (activeContract) {
          await this.prisma.employeeContract.update({ where: { id: activeContract.id }, data: contractData });
        } else {
          await this.prisma.employeeContract.create({
            data: {
              employeeId: employee.id,
              startDate: new Date(),
              type: (contractData.type as any) ?? 'PERMANENT',
              salary: contractData.salary ?? null,
              frequency: contractData.frequency ?? 'MONTHLY',
            },
          });
        }
      }

      if (dto.shiftStartAt && dto.shiftEndAt) {
        await this.prisma.shift.create({
          data: {
            employeeId: employee.id,
            startAt: new Date(dto.shiftStartAt),
            endAt: new Date(dto.shiftEndAt),
            type: (dto.shiftType as any) ?? 'DAY',
          },
        });
      }
    }

    if (passwordReset) await this.revokeSessionsAfterReset(id, actor.id);
    return this.findOne(id, actor.id);
  }

  async clockIn(userId: string) {
    const employee = await this.prisma.employee.findFirst({
      where: { userId, status: 'ACTIVE' },
      select: { id: true, clinicId: true, shiftPattern: true, rotationAnchorAt: true, rotationDays: true, permanentShiftEndTime: true, permanentWorkDays: true },
    });
    // Opening a screen must never fail because HR has not created the
    // employee record yet: attendance is simply not tracked for this user.
    if (!employee) return null;
    const now = new Date();
    const existing = await this.prisma.attendance.findFirst({
      where: {
        employeeId: employee.id,
        clockOutAt: null,
      },
      orderBy: { createdAt: 'desc' },
    });
    if (existing) {
      return this.prisma.attendance.update({ where: { id: existing.id }, data: { clockInAt: existing.clockInAt ?? now, status: 'PRESENT' } });
    }
    const planned = await this.resolvePlannedShift(employee, now);
    const late = planned ? now.getTime() > planned.startAt.getTime() + 5 * 60_000 : false;
    return this.prisma.attendance.create({
      data: {
        employeeId: employee.id,
        shiftId: planned?.id || undefined,
        plannedStartAt: planned?.startAt,
        plannedEndAt: planned?.endAt,
        clockInAt: now,
        status: late ? 'LATE' : 'PRESENT',
      },
    });
  }

  async clockOut(userId: string) {
    const employee = await this.prisma.employee.findFirst({ where: { userId } });
    if (!employee) throw new NotFoundException('Employe introuvable');
    const attendance = await this.prisma.attendance.findFirst({
      where: {
        employeeId: employee.id,
        clockOutAt: null,
      },
      orderBy: { createdAt: 'desc' },
    });
    if (!attendance) {
      return this.prisma.attendance.create({ data: { employeeId: employee.id, clockInAt: new Date(), clockOutAt: new Date(), status: 'PRESENT', handoverState: 'COMPLETED' } });
    }
    return this.prisma.attendance.update({ where: { id: attendance.id }, data: { clockOutAt: new Date(), handoverState: 'COMPLETED' } });
  }

  async getShiftHandover(userId: string) {
    const employee = await this.prisma.employee.findFirst({ where: { userId, status: 'ACTIVE' }, select: { id: true } });
    if (!employee) return { applicable: false, due: false };
    const attendance = await this.prisma.attendance.findFirst({
      where: { employeeId: employee.id, clockOutAt: null, plannedEndAt: { not: null } },
      orderBy: { plannedEndAt: 'desc' },
    });
    if (!attendance?.plannedEndAt) return { applicable: true, due: false };
    const now = new Date();
    const due = attendance.plannedEndAt <= now && (!attendance.departureReminderAt || attendance.departureReminderAt <= now);
    return {
      applicable: true,
      due,
      attendanceId: attendance.id,
      plannedEndAt: attendance.plannedEndAt,
      reminderAt: attendance.departureReminderAt,
      deferredCount: attendance.departureDeferredCount,
    };
  }

  async decideShiftHandover(userId: string, input: { decision: 'LEAVE' | 'REMIND'; reminderMinutes?: number; reason?: string }) {
    const employee = await this.prisma.employee.findFirst({ where: { userId, status: 'ACTIVE' }, select: { id: true, clinicId: true } });
    if (!employee) throw new NotFoundException('Employé introuvable.');
    const attendance = await this.prisma.attendance.findFirst({
      where: { employeeId: employee.id, clockOutAt: null, plannedEndAt: { lte: new Date() } },
      orderBy: { plannedEndAt: 'desc' },
    });
    if (!attendance) throw new BadRequestException('Aucune relève arrivée à échéance ne demande votre décision.');
    const now = new Date();
    if (input.decision === 'LEAVE') {
      const result = await this.prisma.attendance.update({ where: { id: attendance.id }, data: { clockOutAt: now, handoverState: 'COMPLETED', departureReminderAt: null, departureReason: input.reason?.trim() || null } });
      await this.prisma.auditTrail.create({ data: { actorId: userId, entity: 'Attendance', entityId: attendance.id, action: 'UPDATE', after: { event: 'SHIFT_HANDOVER_COMPLETED', clinicId: employee.clinicId, plannedEndAt: attendance.plannedEndAt.toISOString(), clockOutAt: now.toISOString() } } });
      return { action: 'LEAVE' as const, attendance: result };
    }
    const minutes = Number(input.reminderMinutes);
    if (![5, 10, 15].includes(minutes)) throw new BadRequestException('Le rappel doit être fixé à 5, 10 ou 15 minutes.');
    const reminderAt = new Date(now.getTime() + minutes * 60_000);
    const result = await this.prisma.attendance.update({ where: { id: attendance.id }, data: { handoverState: 'DEFERRED', departureReminderAt: reminderAt, departureReminderMinutes: minutes, departureDeferredCount: { increment: 1 }, departureReason: input.reason?.trim() || null } });
    await this.prisma.auditTrail.create({ data: { actorId: userId, entity: 'Attendance', entityId: attendance.id, action: 'UPDATE', after: { event: 'SHIFT_HANDOVER_DEFERRED', clinicId: employee.clinicId, reminderMinutes: minutes, reminderAt: reminderAt.toISOString() } } });
    return { action: 'REMIND' as const, reminderAt, attendance: result };
  }

  async getAttendanceSummary(actorId: string, requestedDays?: number) {
    const actor = await this.prisma.user.findUnique({ where: { id: actorId }, select: { clinicId: true } });
    if (!actor?.clinicId) throw new BadRequestException('Administrateur non rattaché à un établissement.');
    const days = Math.min(90, Math.max(1, Number(requestedDays) || 30));
    const since = new Date(Date.now() - days * 86_400_000);
    const entries = await this.prisma.attendance.findMany({
      where: { createdAt: { gte: since }, employee: { clinicId: actor.clinicId } },
      select: { id: true, clockInAt: true, clockOutAt: true, plannedStartAt: true, plannedEndAt: true, handoverState: true, departureDeferredCount: true, employee: { select: { firstName: true, lastName: true, user: { select: { displayName: true } } } } },
      orderBy: { createdAt: 'desc' }, take: 1000,
    });
    const row = (entry: typeof entries[number]) => {
      const name = entry.employee.user?.displayName || `${entry.employee.firstName} ${entry.employee.lastName}`;
      const lateMinutes = entry.clockInAt && entry.plannedStartAt ? Math.max(0, Math.round((entry.clockInAt.getTime() - entry.plannedStartAt.getTime()) / 60_000)) : 0;
      const earlyMinutes = entry.clockInAt && entry.plannedStartAt ? Math.max(0, Math.round((entry.plannedStartAt.getTime() - entry.clockInAt.getTime()) / 60_000)) : 0;
      const effectiveOut = entry.clockOutAt || new Date();
      const overrunMinutes = entry.plannedEndAt ? Math.max(0, Math.round((effectiveOut.getTime() - entry.plannedEndAt.getTime()) / 60_000)) : 0;
      return { attendanceId: entry.id, name, lateMinutes, earlyMinutes, overrunMinutes, handoverState: entry.handoverState, deferrals: entry.departureDeferredCount, plannedEndAt: entry.plannedEndAt, clockOutAt: entry.clockOutAt };
    };
    const rows = entries.map(row);
    return {
      days,
      totals: { attendances: rows.length, late: rows.filter((item) => item.lateMinutes > 0).length, early: rows.filter((item) => item.earlyMinutes > 0).length, openOverruns: rows.filter((item) => item.overrunMinutes > 0 && !item.clockOutAt).length },
      latest: rows.slice(0, 10),
      mostLate: [...rows].filter((item) => item.lateMinutes > 0).sort((a, b) => b.lateMinutes - a.lateMinutes).slice(0, 10),
      earliest: [...rows].filter((item) => item.earlyMinutes > 0).sort((a, b) => b.earlyMinutes - a.earlyMinutes).slice(0, 10),
      longestWaiting: [...rows].filter((item) => item.overrunMinutes > 0).sort((a, b) => b.overrunMinutes - a.overrunMinutes).slice(0, 10),
    };
  }

  async remove(id: string, actorId?: string) {
    await this.requireSameClinicUser(id, actorId);
    await this.prisma.user.delete({ where: { id } });
    return { deleted: true };
  }
}
