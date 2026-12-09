import { HospitalizationStatus } from '@prisma/client';
import { IsBoolean, IsDateString, IsEnum, IsIn, IsOptional, IsString } from 'class-validator';

export class UpdateHospitalizationDto {
  @IsString()
  @IsOptional()
  patientId?: string;

  @IsString()
  @IsOptional()
  serviceUnitId?: string;

  @IsDateString()
  @IsOptional()
  admittedAt?: string;

  @IsString()
  @IsOptional()
  admissionReason?: string;

  @IsString()
  @IsOptional()
  dischargeReason?: string;

  @IsString()
  @IsOptional()
  physicianId?: string;

  @IsString()
  @IsOptional()
  nurseInChargeId?: string;

  /** DOMICILE, TRANSFERT_EXTERNE, CONTRE_AVIS, DECES or EVASION. */
  @IsIn(['DOMICILE', 'TRANSFERT_EXTERNE', 'CONTRE_AVIS', 'DECES', 'EVASION'])
  @IsOptional()
  dischargeMode?: string;

  /** The physician attests that no treatment is to be continued after a home discharge. */
  @IsBoolean()
  @IsOptional()
  noDischargeTreatment?: boolean;

  @IsEnum(HospitalizationStatus)
  @IsOptional()
  status?: HospitalizationStatus;
}
