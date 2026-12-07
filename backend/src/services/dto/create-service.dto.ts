import { ServiceCategory } from '@prisma/client';
import { IsBoolean, IsEnum, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

export class CreateServiceDto {
  @IsNotEmpty()
  @IsString()
  name: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsBoolean()
  isParamedical?: boolean;

  @IsOptional()
  @IsBoolean()
  active?: boolean;

  /** Required for a free-standing catalog service. A department-linked
   * service obtains this value from the structured DepartmentType. */
  @IsOptional()
  @IsEnum(ServiceCategory)
  category?: ServiceCategory;

  /** Precise address where patients are sent (building and floor required). */
  @IsOptional() @IsString() @MaxLength(80) building?: string;
  @IsOptional() @IsString() @MaxLength(40) floor?: string;
  @IsOptional() @IsString() @MaxLength(80) wing?: string;
  @IsOptional() @IsString() @MaxLength(240) location?: string;
}
