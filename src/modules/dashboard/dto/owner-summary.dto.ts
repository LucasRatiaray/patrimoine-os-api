import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class OwnerKpisDto {
  @ApiProperty({ description: 'Taux d’occupation en % (0–100)' })
  occupancyRate!: number;

  @ApiProperty({ description: 'Loyers encaissés ce mois-ci (€)' })
  totalMonthlyRent!: number;

  @ApiProperty({ description: 'Montant total en retard ou impayé (€)' })
  overdueAmount!: number;

  @ApiProperty({ description: 'Nombre de locataires en retard' })
  overdueCount!: number;

  @ApiProperty({ description: 'Incidents ouverts (module à venir : 0)' })
  openIncidents!: number;

  @ApiProperty()
  totalProperties!: number;

  @ApiProperty()
  rentedProperties!: number;
}

export class RentAlertDto {
  @ApiProperty({ description: 'Identifiant de l’échéance (pour la relance)' })
  id!: string;

  @ApiProperty()
  tenantName!: string;

  @ApiProperty()
  propertyAddress!: string;

  @ApiProperty()
  amount!: number;

  @ApiProperty()
  daysOverdue!: number;

  @ApiProperty({ enum: ['high', 'medium'] })
  severity!: 'high' | 'medium';
}

export class ActivityItemDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ enum: ['payment', 'lease', 'incident', 'document'] })
  type!: 'payment' | 'lease' | 'incident' | 'document';

  @ApiProperty()
  description!: string;

  @ApiProperty({ description: 'ISO 8601' })
  timestamp!: string;

  @ApiPropertyOptional()
  amount?: number;
}

export class PropertySummaryDto {
  @ApiProperty()
  total!: number;

  @ApiProperty()
  rented!: number;

  @ApiProperty()
  vacant!: number;

  @ApiProperty()
  underWorks!: number;
}

export class TopPropertyDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  address!: string;

  @ApiProperty()
  monthlyRent!: number;

  @ApiProperty({ description: 'Mois loués sur les 12 derniers (%)' })
  occupancyRate!: number;
}

export class OwnerSummaryDto {
  @ApiProperty({ type: OwnerKpisDto })
  kpis!: OwnerKpisDto;

  @ApiProperty({ type: [RentAlertDto] })
  alerts!: RentAlertDto[];

  @ApiProperty({ type: [ActivityItemDto] })
  recentActivity!: ActivityItemDto[];

  @ApiProperty({ type: PropertySummaryDto })
  propertySummary!: PropertySummaryDto;

  @ApiProperty({ type: [TopPropertyDto] })
  topProperties!: TopPropertyDto[];
}
