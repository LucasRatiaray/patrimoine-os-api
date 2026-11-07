import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { IsCalendarDate } from '../../../shared/validation/is-calendar-date.decorator';

const MAX_AMOUNT = 99_999_999.99;

export class CreateLeaseDto {
  @ApiProperty()
  @IsUUID()
  propertyId!: string;

  @ApiProperty()
  @IsUUID()
  tenantId!: string;

  @ApiProperty({ example: 1250 })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(MAX_AMOUNT)
  monthlyRent!: number;

  @ApiProperty({ example: 120 })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(MAX_AMOUNT)
  charges!: number;

  @ApiProperty({ example: 1250 })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(MAX_AMOUNT)
  deposit!: number;

  @ApiProperty({ example: '2026-01-15' })
  @IsCalendarDate()
  leaseStart!: string;

  @ApiPropertyOptional({ example: '2029-01-14' })
  @IsOptional()
  @IsCalendarDate()
  leaseEnd?: string;

  @ApiProperty({ example: '3 ans (vide)' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(1)
  @MaxLength(50)
  leaseDuration!: string;
}
