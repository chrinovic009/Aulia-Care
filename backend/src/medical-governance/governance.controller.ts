import { Body, Controller, Get, Param, Post, Put, Query, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { GovernanceService } from './governance.service';
import { ReferralsService } from './referrals.service';
import { ReferralDto, DecisionDto, DirectorGrantDto, PolicyDto } from './governance.dto';
type Authed={user:{userId:string}};
const REFERRERS=['PHYSICIAN','SURGEON','ANESTHESIOLOGIST','MIDWIFE'] as const;
@Controller('medical-governance') @UseGuards(JwtAuthGuard,RolesGuard)
export class GovernanceController {
 constructor(private readonly service:GovernanceService,private readonly referralsService:ReferralsService){}
 @Get('physicians') @Roles('PHYSICIAN','ADMIN','SUPER_ADMIN') physicians(@Request() r:any){return this.service.physicians(r.user.userId);}
 @Put('director') @Roles('ADMIN','SUPER_ADMIN') grant(@Request() r:any,@Body() d:DirectorGrantDto){return this.service.grant(r.user.userId,d);}
 @Get('policies') @Roles('MEDICAL_DIRECTOR') policies(@Request() r:any){return this.service.policies(r.user.userId);}
 @Put('policies') @Roles('MEDICAL_DIRECTOR') approve(@Request() r:any,@Body() d:PolicyDto){return this.service.approve(r.user.userId,d);}
 @Get('referrals/targets') @Roles(...REFERRERS) targets(@Request() r:Authed){return this.referralsService.targets(r.user.userId);}
 @Get('referrals/sources') @Roles(...REFERRERS) sources(@Request() r:Authed,@Query('patientId') patientId:string){return this.referralsService.sources(r.user.userId,patientId);}
 @Get('referrals') @Roles(...REFERRERS) list(@Request() r:any){return this.referralsService.list(r.user.userId);}
 @Post('referrals') @Roles(...REFERRERS) create(@Request() r:any,@Body() d:ReferralDto){return this.referralsService.create(r.user.userId,d);}
 @Get('referrals/:id/source') @Roles(...REFERRERS) source(@Request() r:any,@Param('id') id:string){return this.referralsService.source(r.user.userId,id);}
 @Post('referrals/:id/decision') @Roles(...REFERRERS) decide(@Request() r:any,@Param('id') id:string,@Body() d:DecisionDto){return this.referralsService.decide(r.user.userId,id,d);}
 @Post('referrals/:id/open') @Roles('PHYSICIAN') open(@Request() r:any,@Param('id') id:string){return this.referralsService.open(r.user.userId,id);}
}
