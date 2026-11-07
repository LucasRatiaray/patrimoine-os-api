import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsLatitude,
  IsLongitude,
  IsNumber,
  IsOptional,
  IsString,
  IsUrl,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { PropertyStatus } from '../entities/property.entity';

const MAX_AMOUNT = 99_999_999.99;
const MAX_PHOTOS = 20;
const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class CoordinatesDto {
  @ApiProperty({ example: 48.8566 })
  @IsLatitude()
  lat!: number;

  @ApiProperty({ example: 2.3522 })
  @IsLongitude()
  lng!: number;
}

export class CreatePropertyDto {
  @ApiProperty({ example: 'Appartement T3 centre-ville' })
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(150)
  name!: string;

  @ApiProperty({ example: '24 Rue de la République, 75011 Paris' })
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  address!: string;

  @ApiPropertyOptional({
    enum: PropertyStatus,
    default: PropertyStatus.Vacant,
    description:
      '« occupé » est géré par les baux : refusé à la création, et un bien loué ne change pas de statut ici (409).',
  })
  @IsOptional()
  @IsEnum(PropertyStatus)
  status?: PropertyStatus;

  @ApiProperty({ example: 1250 })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(MAX_AMOUNT)
  monthlyRent!: number;

  @ApiPropertyOptional({ example: 120, default: 0 })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(MAX_AMOUNT)
  charges?: number;

  @ApiPropertyOptional({ example: 1250, default: 0 })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(MAX_AMOUNT)
  deposit?: number;

  @ApiPropertyOptional({ example: 'C (124 kWh/m².an)' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(50)
  dpe?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string;

  @ApiPropertyOptional({ example: 'https://cdn.example.com/photo.jpg' })
  @IsOptional()
  @IsUrl({ protocols: ['https', 'http'], require_protocol: true })
  @MaxLength(2048)
  imageUrl?: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_PHOTOS)
  @IsUrl(
    { protocols: ['https', 'http'], require_protocol: true },
    { each: true },
  )
  @MaxLength(2048, { each: true })
  photos?: string[];

  @ApiPropertyOptional({
    default: false,
    description:
      'Annonce publiée : tant que le bien est libre, les candidats peuvent déposer un dossier',
  })
  @IsOptional()
  @IsBoolean()
  listed?: boolean;

  @ApiPropertyOptional({ type: CoordinatesDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => CoordinatesDto)
  coordinates?: CoordinatesDto;
}
