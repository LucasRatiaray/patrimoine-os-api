import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { PropertyStatus } from '../entities/property.entity';

export const PROPERTY_STATUS_FILTERS = [
  'all',
  ...Object.values(PropertyStatus),
] as const;
export type PropertyStatusFilter = (typeof PROPERTY_STATUS_FILTERS)[number];

export const PROPERTY_SORT_FIELDS = ['addedDate', 'monthlyRent'] as const;
export type PropertySortField = (typeof PROPERTY_SORT_FIELDS)[number];

export const SORT_ORDERS = ['asc', 'desc'] as const;
export type SortOrder = (typeof SORT_ORDERS)[number];

export const MAX_PAGE_SIZE = 100;

export class ListPropertiesQueryDto {
  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;

  @ApiPropertyOptional({ default: 10, minimum: 1, maximum: MAX_PAGE_SIZE })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE_SIZE)
  limit: number = 10;

  @ApiPropertyOptional({ description: 'Recherche sur le nom ou l’adresse' })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional({ enum: PROPERTY_STATUS_FILTERS, default: 'all' })
  @IsOptional()
  @IsIn(PROPERTY_STATUS_FILTERS)
  status: PropertyStatusFilter = 'all';

  @ApiPropertyOptional({ enum: PROPERTY_SORT_FIELDS, default: 'addedDate' })
  @IsOptional()
  @IsIn(PROPERTY_SORT_FIELDS)
  sortBy: PropertySortField = 'addedDate';

  @ApiPropertyOptional({ enum: SORT_ORDERS, default: 'desc' })
  @IsOptional()
  @IsIn(SORT_ORDERS)
  sortOrder: SortOrder = 'desc';
}
