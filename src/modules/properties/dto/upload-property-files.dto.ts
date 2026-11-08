import { ApiProperty } from '@nestjs/swagger';
import { IsEnum } from 'class-validator';
import { PropertyFileKind } from '../entities/property-file.entity';

/** Champ texte du dépôt (multipart) ; les fichiers sont dans le champ `files`. */
export class UploadPropertyFilesDto {
  @ApiProperty({
    enum: PropertyFileKind,
    description:
      'photo : galerie (images) ; document : coffre-fort (PDF ou images)',
  })
  @IsEnum(PropertyFileKind)
  kind!: PropertyFileKind;
}
