import { ApiProperty } from '@nestjs/swagger';
import { IsString, Length } from 'class-validator';

export class VerifyTwoFactorDto {
  @ApiProperty({ example: '123456', description: 'Code TOTP à 6 chiffres' })
  @IsString()
  @Length(6, 6)
  code!: string;
}

export class TwoFactorSetupResponseDto {
  @ApiProperty({ description: 'Clé secrète d’authentification TOTP' })
  secret!: string;

  @ApiProperty({
    description: 'URL otpauth pour les applications Authenticator',
  })
  otpauthUrl!: string;

  @ApiProperty({ description: 'Image DataURL du QR code' })
  qrCodeDataUrl!: string;
}
