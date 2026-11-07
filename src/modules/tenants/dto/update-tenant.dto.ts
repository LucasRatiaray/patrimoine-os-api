import { PartialType } from '@nestjs/swagger';
import { CreateTenantDto } from './create-tenant.dto';

/** Mise à jour partielle : seuls les champs fournis sont modifiés. */
export class UpdateTenantDto extends PartialType(CreateTenantDto) {}
