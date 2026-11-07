import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { Lease } from '../entities/lease.entity';

export class LeaseResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  propertyId!: string;

  @ApiProperty()
  propertyName!: string;

  @ApiProperty()
  propertyAddress!: string;

  @ApiProperty()
  tenantId!: string;

  @ApiProperty()
  tenantName!: string;

  @ApiProperty()
  monthlyRent!: number;

  @ApiProperty()
  charges!: number;

  @ApiProperty()
  deposit!: number;

  @ApiProperty({ example: '2026-01-15' })
  leaseStart!: string;

  @ApiPropertyOptional({ example: '2029-01-14' })
  leaseEnd?: string;

  @ApiProperty({ example: '3 ans (vide)' })
  leaseDuration!: string;

  @ApiProperty({ enum: ['active', 'ended'] })
  status!: 'active' | 'ended';

  @ApiPropertyOptional({ description: 'Date de résiliation effective' })
  terminatedAt?: string;

  /** `lease.property` et `lease.tenant` doivent être chargés. */
  static fromEntity(lease: Lease): LeaseResponseDto {
    const tenant = lease.tenant;

    return {
      id: lease.id,
      propertyId: lease.propertyId,
      propertyName: lease.property?.name ?? '',
      propertyAddress: lease.property?.address ?? '',
      tenantId: lease.tenantId,
      tenantName: tenant ? `${tenant.firstName} ${tenant.lastName}` : '',
      monthlyRent: lease.monthlyRent,
      charges: lease.charges,
      deposit: lease.deposit,
      leaseStart: lease.startDate,
      leaseEnd: lease.endDate ?? undefined,
      leaseDuration: lease.durationLabel,
      status: lease.isActive() ? 'active' : 'ended',
      terminatedAt: lease.terminatedAt ?? undefined,
    };
  }
}
