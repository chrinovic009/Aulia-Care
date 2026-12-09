import { BadRequestException, ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { openAccessCode, sealAccessCode } from './access-code-vault';
import { generateSecret, otpauthUri, verifyTotp } from './totp';

export const OTP_REQUIRED = 'OTP_REQUIRED';

/**
 * Optional second factor for staff accounts: a 6-digit code from an
 * authenticator application. The secret is sealed (AES-256-GCM), confirmed
 * by a first code before it protects the account, and a code is never
 * accepted twice. An administrator of the same establishment can remove it
 * when a phone is lost; the account then signs in with its password alone.
 */
@Injectable()
export class TwoFactorService {
  constructor(private readonly prisma: PrismaService) {}

  async status(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { totpEnabledAt: true, totpPendingCipher: true } });
    if (!user) throw new NotFoundException('Compte introuvable.');
    return { enabled: Boolean(user.totpEnabledAt), enabledAt: user.totpEnabledAt, pending: Boolean(user.totpPendingCipher) };
  }

  async setup(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { username: true, totpEnabledAt: true } });
    if (!user) throw new NotFoundException('Compte introuvable.');
    if (user.totpEnabledAt) throw new BadRequestException('La double authentification est déjà active.');
    const secret = generateSecret();
    await this.prisma.user.update({ where: { id: userId }, data: { totpPendingCipher: sealAccessCode(secret) } });
    // Shown once to the account holder, who types it (or the link) into the authenticator application.
    return { secret: secret.replace(/(.{4})/g, '$1 ').trim(), uri: otpauthUri(secret, user.username) };
  }

  async enable(userId: string, code: string | undefined, now = Date.now()) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { totpPendingCipher: true } });
    const secret = user?.totpPendingCipher ? openAccessCode(user.totpPendingCipher) : null;
    if (!secret) throw new BadRequestException('Lancez d’abord la configuration.');
    const step = verifyTotp(secret, code ?? '', now);
    if (step === null) throw new BadRequestException('Code incorrect : vérifiez l’heure du téléphone et réessayez.');
    await this.prisma.user.update({ where: { id: userId }, data: { totpSecretCipher: user!.totpPendingCipher, totpPendingCipher: null, totpEnabledAt: new Date(now), totpLastStep: step } });
    await this.prisma.auditTrail.create({ data: { actorId: userId, entity: 'User', entityId: userId, action: 'UPDATE', after: { event: 'TWO_FACTOR_ENABLED' } } });
    return { enabled: true };
  }

  async disable(userId: string, code: string | undefined) {
    await this.assertCode(userId, code);
    await this.prisma.user.update({ where: { id: userId }, data: { totpSecretCipher: null, totpPendingCipher: null, totpEnabledAt: null, totpLastStep: null } });
    await this.prisma.auditTrail.create({ data: { actorId: userId, entity: 'User', entityId: userId, action: 'UPDATE', after: { event: 'TWO_FACTOR_DISABLED' } } });
    return { enabled: false };
  }

  /** Lost phone: an administrator of the same establishment removes the second factor. */
  async adminReset(actorId: string, account: string) {
    const [actor, target] = await Promise.all([
      this.prisma.user.findUnique({ where: { id: actorId }, select: { clinicId: true, primaryRole: true } }),
      this.prisma.user.findFirst({ where: { OR: [{ id: account }, { username: account.trim().toLowerCase() }, { email: account.trim().toLowerCase() }] }, select: { id: true, clinicId: true, totpEnabledAt: true } }),
    ]);
    if (!actor || !['ADMIN', 'SUPER_ADMIN'].includes(String(actor.primaryRole))) throw new ForbiddenException('Réservé à l’administration.');
    if (!target || (actor.primaryRole !== 'SUPER_ADMIN' && target.clinicId !== actor.clinicId)) throw new NotFoundException('Compte introuvable.');
    const targetId = target.id;
    if (actorId === targetId) throw new ForbiddenException('Utilisez votre propre écran de sécurité.');
    await this.prisma.user.update({ where: { id: targetId }, data: { totpSecretCipher: null, totpPendingCipher: null, totpEnabledAt: null, totpLastStep: null } });
    await this.prisma.auditTrail.create({ data: { actorId, entity: 'User', entityId: targetId, action: 'UPDATE', after: { event: 'TWO_FACTOR_RESET_BY_ADMIN' } } });
    return { reset: true };
  }

  /** At sign-in: nothing to do without a second factor; otherwise a fresh valid code is required. */
  async assertLogin(userId: string, code: string | undefined, now = Date.now()) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { totpEnabledAt: true } });
    if (!user?.totpEnabledAt) return;
    if (!code) throw new UnauthorizedException({ statusCode: 401, code: OTP_REQUIRED, message: 'Code de vérification requis : ouvrez votre application d’authentification.' });
    await this.assertCode(userId, code, now);
  }

  private async assertCode(userId: string, code: string | undefined, now = Date.now()) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { totpSecretCipher: true, totpLastStep: true } });
    const secret = user?.totpSecretCipher ? openAccessCode(user.totpSecretCipher) : null;
    if (!secret) throw new BadRequestException('La double authentification n’est pas active.');
    const step = verifyTotp(secret, code ?? '', now);
    if (step === null || (user!.totpLastStep !== null && step <= user!.totpLastStep)) throw new UnauthorizedException({ statusCode: 401, code: OTP_REQUIRED, message: 'Code de vérification incorrect ou déjà utilisé.' });
    // Conditional update: two simultaneous sign-ins cannot both use the same code.
    const updated = await this.prisma.user.updateMany({ where: { id: userId, OR: [{ totpLastStep: null }, { totpLastStep: { lt: step } }] }, data: { totpLastStep: step } });
    if (!updated.count) throw new UnauthorizedException({ statusCode: 401, code: OTP_REQUIRED, message: 'Code de vérification déjà utilisé.' });
  }
}
