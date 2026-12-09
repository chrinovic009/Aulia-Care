import {Module} from '@nestjs/common';
import {PrismaModule} from '../prisma/prisma.module';
import {ConsultationsModule} from '../consultations/consultations.module';
import {GovernanceController} from './governance.controller';
import {GovernanceService} from './governance.service';
import {ReferralsService} from './referrals.service';
import {NotificationsModule} from '../notifications/notifications.module';
import {OnCallModule} from '../on-call/on-call.module';
@Module({imports:[PrismaModule,ConsultationsModule,NotificationsModule,OnCallModule],providers:[GovernanceService,ReferralsService],controllers:[GovernanceController]})
export class GovernanceModule {}
