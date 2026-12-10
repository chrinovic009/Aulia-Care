import { Global, Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { AuthModule } from '../../auth/auth.module';
import { PlatformLayersController } from './platform-layers.controller';
import { PlatformLayerAccessGuard } from './platform-layer-access.guard';
import { PlatformLayersService } from './platform-layers.service';
import { CareModulesController } from '../modules/care-modules.controller';
import { CareModulesService } from '../modules/care-modules.service';

@Global()
@Module({
  imports: [PrismaModule, AuthModule],
  controllers: [PlatformLayersController, CareModulesController],
  providers: [PlatformLayersService, PlatformLayerAccessGuard, CareModulesService],
  exports: [PlatformLayersService, PlatformLayerAccessGuard, CareModulesService],
})
export class PlatformLayersModule {}
