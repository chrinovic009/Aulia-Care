import { RoomKind } from '@prisma/client';
import { ArrayUnique, IsArray, IsEnum, IsNumber, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

export class CreateRoomDto {
  @IsEnum(RoomKind) kind!: RoomKind;
  @IsString() @MaxLength(80) number!: string;
  @IsString() @MaxLength(120) name!: string;
  /** Precise address: building and floor required, wing and landmark optional. */
  @IsString() @MaxLength(80) building!: string;
  @IsString() @MaxLength(40) floor!: string;
  @IsOptional() @IsString() @MaxLength(80) wing?: string;
  @IsOptional() @IsString() @MaxLength(240) location?: string;
  @IsString() serviceUnitId!: string;
  /** Required for a paramedical room: the service working there. */
  @IsOptional() @IsString() paramedicalServiceId?: string;
  @IsOptional() @IsArray() @ArrayUnique() @IsString({ each: true }) staffUserIds?: string[];
  /** Price of one night, for a hospitalization room (CDF). */
  @IsOptional() @IsNumber() @Min(0) @Max(100_000_000) dailyRate?: number | null;
}

export class UpdateRoomDto {
  @IsOptional() @IsEnum(RoomKind) kind?: RoomKind;
  @IsOptional() @IsString() @MaxLength(80) number?: string;
  @IsOptional() @IsString() @MaxLength(120) name?: string;
  @IsOptional() @IsString() @MaxLength(80) building?: string;
  @IsOptional() @IsString() @MaxLength(40) floor?: string;
  @IsOptional() @IsString() @MaxLength(80) wing?: string;
  @IsOptional() @IsString() @MaxLength(240) location?: string;
  @IsOptional() @IsString() serviceUnitId?: string;
  @IsOptional() @IsString() paramedicalServiceId?: string | null;
  @IsOptional() @IsString() status?: string;
  @IsOptional() @IsArray() @ArrayUnique() @IsString({ each: true }) staffUserIds?: string[];
  /** Price of one night, for a hospitalization room (CDF); null removes it. */
  @IsOptional() @IsNumber() @Min(0) @Max(100_000_000) dailyRate?: number | null;
}
