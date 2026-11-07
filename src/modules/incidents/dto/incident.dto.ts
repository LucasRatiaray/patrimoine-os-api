import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';
import {
  Incident,
  IncidentCategory,
  IncidentStatus,
  IncidentUrgency,
} from '../entities/incident.entity';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class CreateIncidentDto {
  @ApiProperty({ description: 'Bail en cours du locataire concerné' })
  @IsUUID()
  leaseId!: string;

  @ApiProperty({ example: 'Fuite sous l’évier' })
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(150)
  title!: string;

  @ApiProperty({ enum: IncidentCategory })
  @IsEnum(IncidentCategory)
  category!: IncidentCategory;

  @ApiProperty({ enum: IncidentUrgency })
  @IsEnum(IncidentUrgency)
  urgency!: IncidentUrgency;

  @ApiProperty()
  @Transform(trim)
  @IsString()
  @MinLength(10)
  @MaxLength(3000)
  description!: string;
}

export class UpdateIncidentStatusDto {
  @ApiProperty({ enum: IncidentStatus })
  @IsEnum(IncidentStatus)
  status!: IncidentStatus;

  @ApiPropertyOptional({ description: 'Commentaire ajouté à l’historique' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(1000)
  comment?: string;
}

export class IncidentTimelineEventDto {
  @ApiProperty() id!: string;
  @ApiProperty({ description: 'ISO 8601' }) date!: string;
  @ApiProperty({ enum: IncidentStatus }) status!: IncidentStatus;
  @ApiProperty() comment!: string;
  @ApiProperty() updatedBy!: string;
}

export class IncidentAttachmentDto {
  @ApiProperty() id!: string;
  @ApiProperty({ description: 'Nom du fichier déposé' }) name!: string;
  @ApiProperty({ example: 'image/jpeg' }) mimeType!: string;
  @ApiProperty({ description: 'Taille en octets' }) size!: number;
  @ApiProperty() uploadedBy!: string;
  @ApiProperty({ description: 'ISO 8601' }) createdAt!: string;
  @ApiProperty({
    description:
      'Chemin de téléchargement, relatif à /api/v1 (jeton d’accès requis)',
  })
  url!: string;
}

export class IncidentResponseDto {
  @ApiProperty() id!: string;
  @ApiProperty() leaseId!: string;
  @ApiProperty() tenantId!: string;
  @ApiProperty() tenantName!: string;
  @ApiProperty() propertyId!: string;
  @ApiProperty() propertyName!: string;
  @ApiProperty() title!: string;
  @ApiProperty({ enum: IncidentCategory }) category!: IncidentCategory;
  @ApiProperty({ enum: IncidentUrgency }) urgency!: IncidentUrgency;
  @ApiProperty() description!: string;
  @ApiProperty({ enum: IncidentStatus }) status!: IncidentStatus;
  @ApiProperty({ description: 'ISO 8601' }) createdAt!: string;
  @ApiProperty({ type: [IncidentAttachmentDto] })
  attachments!: IncidentAttachmentDto[];
  @ApiProperty({ type: [IncidentTimelineEventDto] })
  timeline!: IncidentTimelineEventDto[];

  /** `property`, `tenant`, `events` et `attachments` doivent être chargés. */
  static fromEntity(incident: Incident): IncidentResponseDto {
    const tenant = incident.tenant;
    const events = [...(incident.events ?? [])].sort(
      (a, b) => a.createdAt.getTime() - b.createdAt.getTime(),
    );

    return {
      id: incident.id,
      leaseId: incident.leaseId,
      tenantId: incident.tenantId,
      tenantName: tenant ? `${tenant.firstName} ${tenant.lastName}` : '',
      propertyId: incident.propertyId,
      propertyName: incident.property?.name ?? '',
      title: incident.title,
      category: incident.category,
      urgency: incident.urgency,
      description: incident.description,
      status: incident.status,
      createdAt: incident.createdAt.toISOString(),
      attachments: [...(incident.attachments ?? [])]
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
        .map((attachment) => ({
          id: attachment.id,
          name: attachment.originalName,
          mimeType: attachment.mimeType,
          size: attachment.sizeBytes,
          uploadedBy: attachment.uploadedByName,
          createdAt: attachment.createdAt.toISOString(),
          url: `/incidents/${incident.id}/attachments/${attachment.id}`,
        })),
      timeline: events.map((event) => ({
        id: event.id,
        date: event.createdAt.toISOString(),
        status: event.status,
        comment: event.comment,
        updatedBy: event.authorName,
      })),
    };
  }
}
