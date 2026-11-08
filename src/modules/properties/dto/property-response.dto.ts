import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { Lease } from '../../leases/entities/lease.entity';
import type { PropertyComparison } from '../entities/property-comparison.entity';
import {
  type PropertyFile,
  PropertyFileKind,
} from '../entities/property-file.entity';
import { Property, PropertyStatus } from '../entities/property.entity';
import { CoordinatesDto } from './create-property.dto';

/** Photo ou document déposé ; `url` est la route de téléchargement (authentifiée). */
export class PropertyFileDto {
  @ApiProperty() id!: string;
  @ApiProperty({ enum: PropertyFileKind }) kind!: PropertyFileKind;
  @ApiProperty() name!: string;
  @ApiProperty() mimeType!: string;
  @ApiProperty({ description: 'Taille en octets' }) size!: number;
  @ApiProperty({ description: 'Date de dépôt (ISO 8601)' }) addedDate!: string;
  @ApiProperty({ example: '/properties/{id}/files/{fileId}' }) url!: string;

  static fromEntity(file: PropertyFile, url: string): PropertyFileDto {
    return {
      id: file.id,
      kind: file.kind,
      name: file.originalName,
      mimeType: file.mimeType,
      size: file.sizeBytes,
      addedDate: file.createdAt.toISOString(),
      url,
    };
  }
}

/** Comparatif avant/après ; les deux URL sont des routes authentifiées. */
export class PropertyComparisonDto {
  @ApiProperty() id!: string;
  @ApiProperty() title!: string;
  @ApiProperty() category!: string;
  @ApiProperty({ description: 'Fin des travaux, ou date d’ajout (AAAA-MM-JJ)' })
  date!: string;
  @ApiProperty({ description: 'Date d’ajout (ISO 8601)' }) addedDate!: string;
  @ApiProperty({ example: '/properties/{id}/comparisons/{cid}/before' })
  beforeUrl!: string;
  @ApiProperty({ example: '/properties/{id}/comparisons/{cid}/after' })
  afterUrl!: string;

  static fromEntity(comparison: PropertyComparison): PropertyComparisonDto {
    const base = `/properties/${comparison.propertyId}/comparisons/${comparison.id}`;
    return {
      id: comparison.id,
      title: comparison.title,
      category: comparison.category,
      date:
        comparison.doneOn ?? comparison.createdAt.toISOString().slice(0, 10),
      addedDate: comparison.createdAt.toISOString(),
      beforeUrl: `${base}/before`,
      afterUrl: `${base}/after`,
    };
  }
}

export class PropertyResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  address!: string;

  @ApiProperty({ enum: PropertyStatus })
  status!: PropertyStatus;

  @ApiProperty()
  monthlyRent!: number;

  @ApiProperty()
  charges!: number;

  @ApiProperty()
  deposit!: number;

  @ApiProperty()
  dpe!: string;

  @ApiProperty({ description: 'Annonce publiée (candidatures ouvertes)' })
  listed!: boolean;

  @ApiProperty()
  description!: string;

  @ApiProperty({ description: 'Date de création (ISO 8601)' })
  addedDate!: string;

  @ApiPropertyOptional()
  imageUrl?: string;

  @ApiProperty({ type: [String] })
  photos!: string[];

  @ApiProperty({
    type: [PropertyFileDto],
    description: 'Photos et documents déposés',
  })
  files!: PropertyFileDto[];

  @ApiProperty({
    type: [PropertyComparisonDto],
    description: 'Comparatifs avant/après travaux',
  })
  comparisons!: PropertyComparisonDto[];

  @ApiPropertyOptional({ type: CoordinatesDto })
  coordinates?: CoordinatesDto;

  @ApiPropertyOptional({ description: 'Locataire du bail en cours' })
  tenantName?: string;

  @ApiPropertyOptional({ description: 'Début du bail en cours' })
  leaseStart?: string;

  @ApiPropertyOptional({ description: 'Durée du bail en cours' })
  leaseDuration?: string;

  static fromEntity(
    property: Property,
    activeLease?: Lease,
  ): PropertyResponseDto {
    const tenant = activeLease?.tenant;

    const { latitude, longitude } = property;

    return {
      id: property.id,
      name: property.name,
      address: property.address,
      status: property.status,
      monthlyRent: property.monthlyRent,
      charges: property.charges,
      deposit: property.deposit,
      dpe: property.dpe,
      listed: property.listed,
      description: property.description,
      addedDate: property.createdAt.toISOString(),
      imageUrl: property.imageUrl ?? undefined,
      photos: property.photos,
      files: (property.files ?? []).map((f) =>
        PropertyFileDto.fromEntity(
          f,
          `/properties/${property.id}/files/${f.id}`,
        ),
      ),
      comparisons: (property.comparisons ?? []).map((c) =>
        PropertyComparisonDto.fromEntity(c),
      ),
      coordinates:
        latitude !== null && longitude !== null
          ? { lat: latitude, lng: longitude }
          : undefined,
      tenantName: tenant ? `${tenant.firstName} ${tenant.lastName}` : undefined,
      leaseStart: activeLease?.startDate,
      leaseDuration: activeLease?.durationLabel,
    };
  }
}

export class PaginatedPropertiesResponseDto {
  @ApiProperty({ type: [PropertyResponseDto] })
  properties!: PropertyResponseDto[];

  @ApiProperty()
  total!: number;

  @ApiProperty()
  page!: number;

  @ApiProperty()
  limit!: number;

  @ApiProperty()
  totalPages!: number;
}
