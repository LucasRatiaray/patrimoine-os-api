import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsDateString,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

/**
 * Champs texte du comparatif (multipart) ; les photos sont dans les champs
 * de fichier `before` et `after`.
 */
export class CreateComparisonDto {
  @ApiProperty({ example: 'Rénovation de la cuisine' })
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  title!: string;

  @ApiProperty({ example: 'Cuisine' })
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  category!: string;

  @ApiPropertyOptional({
    example: '2026-05-15',
    description: 'Date de fin des travaux',
  })
  @Transform(({ value }: { value: unknown }) =>
    value === '' ? undefined : value,
  )
  @IsOptional()
  @IsDateString({ strict: true })
  doneOn?: string;
}
