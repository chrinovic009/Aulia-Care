import { IsBoolean, IsIn, IsISO8601, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

export class CertifyPatientDeathDto {
  @IsISO8601()
  occurredAt!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  causeOfDeath!: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  clinicalSummary?: string;

  /** Part I (underlying cause) and part II (contributing conditions) of the WHO certificate. */
  @IsOptional() @IsString() @MaxLength(1000) underlyingCause?: string;
  @IsOptional() @IsString() @MaxLength(1000) contributingConditions?: string;
  @IsOptional() @IsIn(['Naturelle', 'Accident', 'Violence', 'Suicide', 'Indéterminée', 'En attente d’enquête']) mannerOfDeath?: string;
  @IsOptional() @IsString() @MaxLength(200) placeOfDeath?: string;
  @IsOptional() @IsBoolean() autopsyRequested?: boolean;
}
