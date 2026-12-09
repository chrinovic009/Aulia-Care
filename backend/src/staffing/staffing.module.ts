import { Global, Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { UsersModule } from '../users/users.module';
import { StaffAvailabilityService } from './staff-availability.service';
import { StaffingController } from './staffing.controller';

/** Who is on duty now: shared by every service that orients a patient. */
@Global()
@Module({
  imports: [PrismaModule, UsersModule],
  controllers: [StaffingController],
  providers: [StaffAvailabilityService],
  exports: [StaffAvailabilityService],
})
export class StaffingModule {}
