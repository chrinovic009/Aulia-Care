import {
  ArrayMaxSize,
  IsArray,
  IsEmail,
  IsDateString,
  IsEnum,
  IsBoolean,
  IsNotEmpty,
  IsNumber,
  IsInt,
  Matches,
  Max,
  Min,
  IsOptional,
  IsString,
  MinLength,
} from 'class-validator';
import { EmployeeShiftPattern, RoleSlug, UserStatus } from '@prisma/client';

export class CreateUserDto {
  @IsEmail()
  email: string;

  @IsString()
  @IsNotEmpty()
  username: string;

  @IsString()
  @IsNotEmpty()
  displayName: string;

  @IsString()
  @IsNotEmpty()
  firstName: string;

  @IsString()
  @IsNotEmpty()
  lastName: string;

  @IsOptional()
  @IsString()
  @MinLength(10)
  password?: string;

  @IsEnum(RoleSlug)
  primaryRole: RoleSlug;

  @IsEnum(UserStatus)
  @IsOptional()
  status?: UserStatus;

  // 🔥 AJOUTS POUR TON SUPER ADMIN
  @IsOptional() @IsString() specialty?: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsString() whatsappUrl?: string;
  @IsOptional() @IsString() facebookUrl?: string;
  @IsOptional() @IsString() instagramUrl?: string;
  @IsOptional() @IsString() linkedinUrl?: string;

  @IsOptional() @IsString() nationality?: string;
  @IsOptional() @IsString() addressCountry?: string;
  @IsOptional() @IsString() addressProvince?: string;
  @IsOptional() @IsString() addressCity?: string;
  @IsOptional() @IsString() addressNeighborhood?: string;
  @IsOptional() @IsString() addressStreet?: string;

  @IsOptional() @IsString() bio?: string;

  @IsOptional() @IsString() gender?: string;
  @IsOptional() @IsDateString() dateOfBirth?: string;
  @IsOptional() @IsString() position?: string;
  @IsOptional() @IsString() employeeNumber?: string;
  @IsOptional() @IsString() departmentId?: string;
  @IsOptional() @IsString() serviceUnitId?: string;
  @IsOptional() @IsBoolean() isResponsible?: boolean;
  @IsOptional() @IsBoolean() isDepartmentResponsible?: boolean;
  @IsOptional() @IsString() contractType?: string;
  @IsOptional() @IsNumber() salary?: number;
  @IsOptional() @IsString() salaryFrequency?: string;
  @IsOptional() @IsDateString() shiftStartAt?: string;
  @IsOptional() @IsDateString() shiftEndAt?: string;
  @IsOptional() @IsString() shiftType?: string;
  @IsOptional() @IsEnum(EmployeeShiftPattern) shiftPattern?: EmployeeShiftPattern;
  @IsOptional() @IsDateString() rotationAnchorAt?: string;
  @IsOptional() @IsInt() @Min(1) @Max(31) rotationDays?: number;
  @IsOptional() @Matches(/^([01]\d|2[0-3]):[0-5]\d$/) permanentShiftEndTime?: string;
  /** Own working days (1 = Monday … 7 = Sunday) of a permanent rota; null follows the establishment. */
  @IsOptional() @IsArray() @ArrayMaxSize(7) @IsInt({ each: true }) @Min(1, { each: true }) @Max(7, { each: true }) permanentWorkDays?: number[] | null;
}
