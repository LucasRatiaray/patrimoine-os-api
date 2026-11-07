import { PartialType } from '@nestjs/swagger';
import { CreatePropertyDto } from './create-property.dto';

/** Mise à jour partielle : seuls les champs fournis sont modifiés. */
export class UpdatePropertyDto extends PartialType(CreatePropertyDto) {}
