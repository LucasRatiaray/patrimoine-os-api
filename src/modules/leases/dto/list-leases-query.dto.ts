import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsUUID } from 'class-validator';

export const LEASE_STATUS_FILTERS = ['all', 'active', 'ended'] as const;
export type LeaseStatusFilter = (typeof LEASE_STATUS_FILTERS)[number];

export class ListLeasesQueryDto {
  @ApiPropertyOptional({ enum: LEASE_STATUS_FILTERS, default: 'all' })
  @IsOptional()
  @IsIn(LEASE_STATUS_FILTERS)
  status: LeaseStatusFilter = 'all';

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  propertyId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  tenantId?: string;
}
