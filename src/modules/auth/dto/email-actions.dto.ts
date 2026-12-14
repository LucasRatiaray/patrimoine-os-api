import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString } from 'class-validator';
import { IsStrongPassword } from '../../../shared/validation/is-strong-password.decorator';

export class VerifyEmailDto {
  @ApiProperty({ description: 'Token de vérification reçu par e-mail' })
  @IsString()
  @IsNotEmpty()
  token!: string;
}

export class ResendVerificationDto {
  @ApiProperty({ example: 'c.shannon@mit.com' })
  @IsString()
  @IsNotEmpty()
  email!: string;
}

export class ForgotPasswordDto {
  @ApiProperty({ example: 'c.shannon@mit.com' })
  @IsString()
  @IsNotEmpty()
  email!: string;
}

export class ResetPasswordDto {
  @ApiProperty({ description: 'Token de réinitialisation reçu par e-mail' })
  @IsString()
  @IsNotEmpty()
  token!: string;

  @ApiProperty({ minLength: 12, example: 'NouveauMotDePasse!2026' })
  @IsStrongPassword()
  password!: string;
}
