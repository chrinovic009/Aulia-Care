import { Module } from '@nestjs/common';
import { AppointmentsService } from './appointments.service';
import { PhysicianAppointmentsService } from './physician-appointments.service';
import { AppointmentsController } from './appointments.controller';
import { PrismaModule } from '../prisma/prisma.module';
import { NotificationsModule } from '../notifications/notifications.module';

@Module({
  imports: [PrismaModule, NotificationsModule],
  providers: [AppointmentsService, PhysicianAppointmentsService],
  controllers: [AppointmentsController],
  exports: [AppointmentsService],
})
export class AppointmentsModule {}
