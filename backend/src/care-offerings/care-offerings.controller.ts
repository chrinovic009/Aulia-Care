import { Body, Controller, Get, Param, Patch, Post, Put, Query, Request, UseGuards } from '@nestjs/common';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CareOfferingsService } from './care-offerings.service';
import { ConsultationTariffsService } from './consultation-tariffs.service';

class OfferingDto {
  @IsOptional() @IsString() @MaxLength(60) parentId?: string | null;
  @IsString() @MaxLength(120) name: string;
  @IsOptional() @IsString() @MaxLength(30) code?: string;
  @IsOptional() @IsString() @MaxLength(500) description?: string;
  /** Null or absent: without tariff. */
  @IsOptional() @IsNumber() @Min(0) price?: number | null;
}

class OfferingPatchDto {
  @IsOptional() @IsString() @MaxLength(120) name?: string;
  @IsOptional() @IsString() @MaxLength(30) code?: string;
  @IsOptional() @IsString() @MaxLength(500) description?: string;
  @IsOptional() @IsNumber() @Min(0) price?: number | null;
  @IsOptional() @IsBoolean() active?: boolean;
}

class ResponsablesDto {
  @IsArray() @ArrayMaxSize(5) @IsString({ each: true }) userIds: string[];
}

class BillItemDto {
  @IsString() @MaxLength(60) offeringId: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) quantity?: number;
}

class BillDto {
  @IsString() @MaxLength(60) patientId: string;
  @IsArray() @ArrayMaxSize(30) @ValidateNested({ each: true }) @Type(() => BillItemDto) items: BillItemDto[];
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}

class AntenatalPricingDto {
  @IsIn(['FREE', 'PER_VISIT', 'PER_PREGNANCY']) mode: string;
  @IsOptional() @IsNumber() @Min(0) amount?: number | null;
}

class FichePolicyDto {
  /** Empty: the fiche does not stay valid. */
  @IsOptional() @IsInt() @Min(1) @Max(365) validityDays?: number | null;
  /** Empty: no lower price for returning patients. */
  @IsOptional() @IsInt() @Min(1) @Max(100) returningDiscountPercent?: number | null;
}

class ConsultationTariffsDto {
  @IsOptional() @IsNumber() @Min(0) general?: number | null;
  @IsOptional() @IsNumber() @Min(0) special?: number | null;
  @IsOptional() @ValidateNested() @Type(() => AntenatalPricingDto) antenatal?: AntenatalPricingDto;
  @IsOptional() @ValidateNested() @Type(() => FichePolicyDto) fiche?: FichePolicyDto;
}

type Authed = { user?: { userId?: string } };
/** Every member of staff may open the screen; the service decides who manages and who bills. */
const STAFF = ['ADMIN', 'SUPER_ADMIN', 'MEDICAL_DIRECTOR', 'PHYSICIAN', 'SURGEON', 'ANESTHESIOLOGIST', 'MIDWIFE', 'NURSE', 'RADIOLOGIST', 'RADIOLOGY_TECHNICIAN', 'LAB_MANAGER', 'LAB_TECHNICIAN', 'PHARMACIST', 'CASHIER', 'RECEPTIONIST', 'FINANCE'];

/** Services of each unit, their prices and their billing; prices of the three consultations. */
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...STAFF)
@Controller('care-offerings')
export class CareOfferingsController {
  constructor(private readonly offerings: CareOfferingsService, private readonly tariffs: ConsultationTariffsService) {}

  @Get('units')
  units(@Request() req: Authed) {
    return this.offerings.units(req.user);
  }

  @Get('units/:id/tree')
  tree(@Param('id') id: string, @Request() req: Authed) {
    return this.offerings.tree(id, req.user);
  }

  @Post('units/:id/items')
  create(@Param('id') id: string, @Body() body: OfferingDto, @Request() req: Authed) {
    return this.offerings.create(id, body, req.user);
  }

  @Patch('items/:id')
  update(@Param('id') id: string, @Body() body: OfferingPatchDto, @Request() req: Authed) {
    return this.offerings.update(id, body, req.user);
  }

  @Get('items/:id/prices')
  prices(@Param('id') id: string, @Request() req: Authed) {
    return this.offerings.prices(id, req.user);
  }

  @Get('candidates')
  @Roles('ADMIN', 'SUPER_ADMIN')
  candidates(@Request() req: Authed) {
    return this.offerings.candidates(req.user);
  }

  @Put('units/:id/responsables')
  @Roles('ADMIN', 'SUPER_ADMIN')
  responsables(@Param('id') id: string, @Body() body: ResponsablesDto, @Request() req: Authed) {
    return this.offerings.setResponsables(id, body.userIds, req.user);
  }

  @Get('catalogue')
  catalogue(@Query('search') search: string | undefined, @Request() req: Authed) {
    return this.offerings.catalogue(search, req.user);
  }

  @Get('patients')
  patients(@Query('search') search: string | undefined, @Request() req: Authed) {
    return this.offerings.patients(search, req.user);
  }

  @Post('invoices')
  invoice(@Body() body: BillDto, @Request() req: Authed) {
    return this.offerings.invoice(body, req.user);
  }

  @Get('consultation-tariffs')
  consultationTariffs(@Request() req: Authed) {
    return this.tariffs.get(req.user);
  }

  @Put('consultation-tariffs')
  @Roles('ADMIN', 'SUPER_ADMIN')
  setConsultationTariffs(@Body() body: ConsultationTariffsDto, @Request() req: Authed) {
    return this.tariffs.set(body, req.user);
  }
}
