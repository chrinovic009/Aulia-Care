import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { ConsoleAccessService } from './console-access.service';
import { ConsoleCommerceService } from './console-commerce.service';
import { ConsoleInsightService } from './console-insight.service';
import { ConsoleOperationsService } from './console-operations.service';
import { ConsoleOrganisationService } from './console-organisation.service';
import { ConsoleTrustService } from './console-trust.service';
import { InstallationReporterService } from './installation-reporter.service';
import { MedicalAccessController, PlatformConsoleController, PlatformInstallationsController } from './platform-console.controller';

@Module({
  imports: [PrismaModule],
  controllers: [PlatformConsoleController, PlatformInstallationsController, MedicalAccessController],
  providers: [ConsoleAccessService, ConsoleOrganisationService, ConsoleCommerceService, ConsoleOperationsService, ConsoleTrustService, ConsoleInsightService, InstallationReporterService],
  exports: [ConsoleOrganisationService],
})
export class PlatformConsoleModule {}
