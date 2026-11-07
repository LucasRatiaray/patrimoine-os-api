import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { Lease } from '../../leases/entities/lease.entity';
import type { Tenant } from '../entities/tenant.entity';

export class TenantActiveLeaseDto {
  @ApiProperty()
  leaseId!: string;

  @ApiProperty()
  propertyId!: string;

  @ApiProperty()
  propertyName!: string;

  @ApiProperty()
  propertyAddress!: string;

  @ApiProperty()
  monthlyRent!: number;

  @ApiProperty()
  charges!: number;

  @ApiProperty()
  securityDeposit!: number;

  @ApiProperty({ example: '2026-01-15' })
  leaseStart!: string;

  @ApiPropertyOptional({ example: '2029-01-14' })
  leaseEnd?: string;

  @ApiProperty({ example: '3 ans (vide)' })
  leaseDuration!: string;
}

export class TenantPreviousLeaseDto {
  @ApiProperty()
  leaseId!: string;

  @ApiProperty()
  propertyId!: string;

  @ApiProperty()
  propertyName!: string;

  @ApiProperty()
  leaseStart!: string;

  @ApiProperty({ description: 'Date de fin effective (résiliation)' })
  leaseEnd!: string;
}

export class TenantResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  firstName!: string;

  @ApiProperty()
  lastName!: string;

  @ApiProperty()
  email!: string;

  @ApiProperty()
  phone!: string;

  @ApiProperty({
    enum: ['active', 'inactive'],
    description: '« active » si le locataire a un bail en cours',
  })
  status!: 'active' | 'inactive';

  @ApiPropertyOptional({ type: TenantActiveLeaseDto })
  activeLease?: TenantActiveLeaseDto;

  @ApiProperty({ type: [TenantPreviousLeaseDto] })
  previousLeases!: TenantPreviousLeaseDto[];

  /**
   * `leases` doit contenir les baux du locataire avec leur bien chargé
   * (relation `property`, biens supprimés inclus pour l'historique).
   */
  static fromEntity(tenant: Tenant, leases: Lease[]): TenantResponseDto {
    const active = leases.find((lease) => lease.isActive());
    const previous = leases
      .filter((lease) => !lease.isActive())
      .sort((a, b) => b.startDate.localeCompare(a.startDate));

    return {
      id: tenant.id,
      firstName: tenant.firstName,
      lastName: tenant.lastName,
      email: tenant.email,
      phone: tenant.phone,
      status: active ? 'active' : 'inactive',
      activeLease: active
        ? {
            leaseId: active.id,
            propertyId: active.propertyId,
            propertyName: active.property?.name ?? '',
            propertyAddress: active.property?.address ?? '',
            monthlyRent: active.monthlyRent,
            charges: active.charges,
            securityDeposit: active.deposit,
            leaseStart: active.startDate,
            leaseEnd: active.endDate ?? undefined,
            leaseDuration: active.durationLabel,
          }
        : undefined,
      previousLeases: previous.map((lease) => ({
        leaseId: lease.id,
        propertyId: lease.propertyId,
        propertyName: lease.property?.name ?? '',
        leaseStart: lease.startDate,
        leaseEnd: lease.terminatedAt ?? '',
      })),
    };
  }
}
