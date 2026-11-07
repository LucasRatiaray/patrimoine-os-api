import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Property, PropertyStatus } from '../entities/property.entity';
import { CoordinatesDto } from './create-property.dto';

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

  @ApiProperty()
  description!: string;

  @ApiProperty({ description: 'Date de création (ISO 8601)' })
  addedDate!: string;

  @ApiPropertyOptional()
  imageUrl?: string;

  @ApiProperty({ type: [String] })
  photos!: string[];

  @ApiPropertyOptional({ type: CoordinatesDto })
  coordinates?: CoordinatesDto;

  static fromEntity(property: Property): PropertyResponseDto {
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
      description: property.description,
      addedDate: property.createdAt.toISOString(),
      imageUrl: property.imageUrl ?? undefined,
      photos: property.photos,
      coordinates:
        latitude !== null && longitude !== null
          ? { lat: latitude, lng: longitude }
          : undefined,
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
