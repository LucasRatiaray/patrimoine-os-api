import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { Lease } from '../../leases/entities/lease.entity';

export class PortalProfileDto {
  @ApiProperty() firstName!: string;
  @ApiProperty() lastName!: string;
  @ApiProperty() email!: string;
  @ApiProperty() phone!: string;
}

export class PortalLeaseDto {
  @ApiProperty() leaseId!: string;
  @ApiProperty() propertyId!: string;
  @ApiProperty() propertyName!: string;
  @ApiProperty() propertyAddress!: string;
  @ApiProperty() monthlyRent!: number;
  @ApiProperty() charges!: number;
  @ApiProperty() deposit!: number;
  @ApiProperty({ example: '2026-01-15' }) leaseStart!: string;
  @ApiPropertyOptional() leaseEnd?: string;
  @ApiProperty() leaseDuration!: string;
  @ApiProperty({ enum: ['active', 'ended'] }) status!: 'active' | 'ended';
  @ApiPropertyOptional() terminatedAt?: string;
  @ApiProperty({ description: 'Bailleur (pour la quittance)' })
  ownerName!: string;
  @ApiProperty() ownerEmail!: string;

  /** `lease.property` et `lease.owner` doivent être chargés. */
  static fromEntity(lease: Lease): PortalLeaseDto {
    const owner = lease.owner;

    return {
      leaseId: lease.id,
      propertyId: lease.propertyId,
      propertyName: lease.property?.name ?? '',
      propertyAddress: lease.property?.address ?? '',
      monthlyRent: lease.monthlyRent,
      charges: lease.charges,
      deposit: lease.deposit,
      leaseStart: lease.startDate,
      leaseEnd: lease.endDate ?? undefined,
      leaseDuration: lease.durationLabel,
      status: lease.isActive() ? 'active' : 'ended',
      terminatedAt: lease.terminatedAt ?? undefined,
      ownerName: owner ? `${owner.firstName} ${owner.lastName}` : '',
      ownerEmail: owner?.email ?? '',
    };
  }
}

export class PortalOverviewDto {
  @ApiProperty({
    description:
      'Faux si aucun propriétaire n’a encore créé de fiche à cet e-mail',
  })
  linked!: boolean;

  @ApiProperty({ type: PortalProfileDto })
  profile!: PortalProfileDto;

  @ApiProperty({ type: [PortalLeaseDto], description: 'Baux en cours d’abord' })
  leases!: PortalLeaseDto[];
}
