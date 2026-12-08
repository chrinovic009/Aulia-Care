import { IsEnum, IsIn, IsNotEmpty, IsNumber, IsOptional, IsString } from 'class-validator';
import { PaymentMethod } from '@prisma/client';

export class CreatePaymentDto {
  @IsString()
  @IsNotEmpty()
  invoiceId: string;

  @IsNumber()
  amount: number;

  @IsEnum(PaymentMethod)
  method: PaymentMethod;

  @IsString()
  @IsOptional()
  reference?: string;

  @IsString()
  @IsOptional()
  note?: string;

  /** Currency handed over (default CDF). In USD, `paidAmount` is converted at the rate of the day. */
  @IsOptional()
  @IsIn(['CDF', 'USD'])
  currency?: 'CDF' | 'USD';

  @IsOptional()
  @IsNumber()
  paidAmount?: number;
}
