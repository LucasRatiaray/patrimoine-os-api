import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsIn,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { UserRole } from '../../users/entities/user.entity';

const SIGNUP_ROLES = [UserRole.Owner, UserRole.Tenant] as const;

export class SignupDto {
  @ApiProperty({ example: 'c.shannon@mit.com' })
  @IsEmail()
  @Transform(({ value }: { value: string }) => value.trim().toLowerCase())
  email!: string;

  @ApiProperty({ minLength: 12, example: 'Motdepasse!2026' })
  @IsString()
  @MinLength(12, {
    message: 'Le mot de passe doit contenir au moins 12 caractères.',
  })
  @MaxLength(128)
  @Matches(/[a-zA-Z]/, {
    message: 'Le mot de passe doit contenir au moins une lettre.',
  })
  @Matches(/\d/, {
    message: 'Le mot de passe doit contenir au moins un chiffre.',
  })
  @Matches(/[^a-zA-Z0-9]/, {
    message: 'Le mot de passe doit contenir au moins un symbole.',
  })
  password!: string;

  @ApiProperty({ example: 'Claude' })
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  firstName!: string;

  @ApiProperty({ example: 'Shannon' })
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  lastName!: string;

  @ApiProperty({ enum: SIGNUP_ROLES })
  @IsIn(SIGNUP_ROLES)
  role!: (typeof SIGNUP_ROLES)[number];
}
