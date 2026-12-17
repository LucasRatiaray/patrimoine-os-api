import { ApiProperty } from '@nestjs/swagger';

/** Valeurs lues telles quelles par le front pour choisir l'icône. */
export enum PropertyHistoryType {
  Tenant = 'tenant',
  Repair = 'repair',
  Incident = 'incident',
}

/** Événement passé du bien : bail, travaux ou incident. */
export class PropertyHistoryEventDto {
  @ApiProperty({ example: 'lease-start-{id}' })
  id!: string;

  @ApiProperty({ description: 'AAAA-MM-JJ, ou ISO 8601 pour un incident' })
  date!: string;

  @ApiProperty({ enum: PropertyHistoryType })
  type!: PropertyHistoryType;

  @ApiProperty()
  title!: string;

  @ApiProperty()
  description!: string;
}
