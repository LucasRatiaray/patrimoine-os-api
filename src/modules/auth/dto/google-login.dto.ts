import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  Length,
} from 'class-validator';
import { UserRole } from '../../users/entities/user.entity';

export class GoogleStartQueryDto {
  @ApiPropertyOptional({
    enum: [UserRole.Owner, UserRole.Tenant],
    description:
      'Profil du compte à créer s’il n’existe pas encore. Sans rôle, seule la connexion à un compte existant est possible.',
  })
  @IsOptional()
  @IsIn([UserRole.Owner, UserRole.Tenant])
  role?: UserRole.Owner | UserRole.Tenant;
}

export class CompleteGoogleLoginDto {
  @ApiProperty({
    description: 'Ticket reçu dans le fragment de l’URL de retour',
  })
  @IsString()
  @IsNotEmpty()
  ticket!: string;

  @ApiPropertyOptional({
    description: 'Code TOTP à 6 chiffres si le 2FA est activé sur le compte',
    example: '123456',
  })
  @IsOptional()
  @IsString()
  @Length(6, 6)
  twoFactorCode?: string;
}
