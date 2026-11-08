import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { PropertyFileDto } from '../../properties/dto/property-response.dto';
import { PropertyFileKind } from '../../properties/entities/property-file.entity';
import type { Property } from '../../properties/entities/property.entity';
import {
  ApplicationDocumentCategory,
  ApplicationStatus,
  RentalApplication,
} from '../entities/rental-application.entity';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

/** Annonce visible des candidats : un bien libre que son propriétaire a publié. */
export class ListingResponseDto {
  @ApiProperty() id!: string;
  @ApiProperty() name!: string;
  @ApiProperty() address!: string;
  @ApiProperty() monthlyRent!: number;
  @ApiProperty() charges!: number;
  @ApiProperty() deposit!: number;
  @ApiProperty() dpe!: string;
  @ApiProperty() description!: string;
  @ApiPropertyOptional() imageUrl?: string;
  @ApiProperty({ type: [String] }) photos!: string[];
  @ApiProperty({
    type: [PropertyFileDto],
    description:
      'Photos déposées par le bailleur (les documents restent privés)',
  })
  uploadedPhotos!: PropertyFileDto[];
  @ApiProperty({ description: 'Prénom du bailleur' }) ownerFirstName!: string;

  static fromEntity(property: Property): ListingResponseDto {
    return {
      id: property.id,
      name: property.name,
      address: property.address,
      monthlyRent: property.monthlyRent,
      charges: property.charges,
      deposit: property.deposit,
      dpe: property.dpe,
      description: property.description,
      imageUrl: property.imageUrl ?? undefined,
      photos: property.photos,
      uploadedPhotos: (property.files ?? [])
        .filter((f) => f.kind === PropertyFileKind.Photo)
        .map((f) =>
          PropertyFileDto.fromEntity(
            f,
            `/listings/${property.id}/photos/${f.id}`,
          ),
        ),
      ownerFirstName: property.owner?.firstName ?? '',
    };
  }
}

/**
 * Champs texte du dépôt (multipart). Les justificatifs sont envoyés dans les
 * champs de fichier `identity`, `residence`, `professional` et `tax`.
 */
export class SubmitApplicationDto {
  @ApiProperty({ description: 'Annonce visée' })
  @IsUUID()
  propertyId!: string;

  @ApiProperty({ example: 'CDI — Ingénieur logiciel' })
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  occupation!: string;

  @ApiProperty({ example: 3200, description: 'Revenus nets mensuels (€)' })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(9_999_999)
  monthlyIncome!: number;

  @ApiPropertyOptional({ example: 'Garant disponible.' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(1000)
  comment?: string;
}

export const DECISION_STATUSES = [
  ApplicationStatus.Accepted,
  ApplicationStatus.Rejected,
  ApplicationStatus.Withdrawn,
] as const;

export class UpdateApplicationStatusDto {
  @ApiProperty({
    enum: DECISION_STATUSES,
    description:
      'Propriétaire : accepted ou rejected. Candidat : withdrawn (retrait de son dossier).',
  })
  @IsIn(DECISION_STATUSES)
  status!: (typeof DECISION_STATUSES)[number];
}

export class ApplicationDocumentDto {
  @ApiProperty() id!: string;
  @ApiProperty({ enum: ApplicationDocumentCategory })
  category!: ApplicationDocumentCategory;
  @ApiProperty() name!: string;
  @ApiProperty() mimeType!: string;
  @ApiProperty({ description: 'Taille en octets' }) size!: number;
  @ApiProperty({ description: 'ISO 8601' }) uploadedAt!: string;
  @ApiProperty({
    description: 'Chemin de téléchargement, relatif à /api/v1 (jeton requis)',
  })
  url!: string;
}

export class ApplicationResponseDto {
  @ApiProperty() id!: string;
  @ApiProperty() propertyId!: string;
  @ApiProperty() propertyName!: string;
  @ApiProperty() propertyAddress!: string;
  @ApiProperty({ description: 'Loyer hors charges du bien' })
  propertyRent!: number;
  @ApiProperty() propertyCharges!: number;
  @ApiProperty() applicantName!: string;
  @ApiProperty() applicantEmail!: string;
  @ApiProperty() occupation!: string;
  @ApiProperty() monthlyIncome!: number;
  @ApiPropertyOptional() comment?: string;
  @ApiProperty({ enum: ApplicationStatus }) status!: ApplicationStatus;
  @ApiProperty({ description: 'ISO 8601' }) submittedAt!: string;
  @ApiPropertyOptional({ description: 'ISO 8601' }) decidedAt?: string;
  @ApiPropertyOptional({
    description: 'Fiche locataire créée à l’acceptation',
  })
  tenantId?: string;
  @ApiProperty({
    description:
      'Justificatifs supprimés : dossier refusé ou retiré (minimisation des données)',
  })
  documentsPurged!: boolean;
  @ApiProperty({ type: [ApplicationDocumentDto] })
  documents!: ApplicationDocumentDto[];

  /** `property` et `documents` doivent être chargés. */
  static fromEntity(application: RentalApplication): ApplicationResponseDto {
    const order = Object.values(ApplicationDocumentCategory);
    return {
      id: application.id,
      propertyId: application.propertyId,
      propertyName: application.property?.name ?? '',
      propertyAddress: application.property?.address ?? '',
      propertyRent: application.property?.monthlyRent ?? 0,
      propertyCharges: application.property?.charges ?? 0,
      applicantName: `${application.applicantFirstName} ${application.applicantLastName}`,
      applicantEmail: application.applicantEmail,
      occupation: application.occupation,
      monthlyIncome: application.monthlyIncome,
      comment: application.comment || undefined,
      status: application.status,
      submittedAt: application.createdAt.toISOString(),
      decidedAt: application.decidedAt?.toISOString(),
      tenantId: application.tenantId ?? undefined,
      documentsPurged: application.documentsPurgedAt !== null,
      documents: [...(application.documents ?? [])]
        .sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category))
        .map((document) => ({
          id: document.id,
          category: document.category,
          name: document.originalName,
          mimeType: document.mimeType,
          size: document.sizeBytes,
          uploadedAt: document.createdAt.toISOString(),
          url: `/applications/${application.id}/documents/${document.id}`,
        })),
    };
  }
}
