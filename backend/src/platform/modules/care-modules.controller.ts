import { Body, Controller, ForbiddenException, Get, Param, Put, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { PrismaService } from '../../prisma/prisma.service';
import { CareModulesService } from './care-modules.service';

type Authed = { user?: { userId?: string; role?: string | null } };

@UseGuards(JwtAuthGuard)
@Controller('platform/modules')
export class CareModulesController {
  constructor(private readonly modules: CareModulesService, private readonly prisma: PrismaService) {}

  private async actor(req: Authed) {
    const user = await this.prisma.user.findUnique({ where: { id: String(req.user?.userId ?? '') }, select: { id: true, primaryRole: true, clinicId: true } });
    if (!user) throw new ForbiddenException('Session invalide.');
    return user;
  }

  @Get('catalog')
  catalog() { return this.modules.catalog(); }

  /** The modules of the caller's establishment (drives the menus). */
  @Get()
  async mine(@Request() req: Authed) {
    const user = await this.actor(req);
    if (!user.clinicId) return { configured: false, preset: null, enabledModules: [], configurationVersion: 0, updatedAt: null };
    return this.modules.snapshot(user.clinicId);
  }

  @Get('clinics/:clinicId')
  async forClinic(@Param('clinicId') clinicId: string, @Request() req: Authed) {
    const user = await this.actor(req);
    return this.modules.forClinic(clinicId, user.primaryRole);
  }

  @Put('clinics/:clinicId')
  async configure(@Param('clinicId') clinicId: string, @Body() body: { preset?: string | null; modules?: string[] }, @Request() req: Authed) {
    const user = await this.actor(req);
    return this.modules.configure(clinicId, body ?? {}, { userId: user.id, role: user.primaryRole });
  }
}
