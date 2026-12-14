import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsIn, IsString, MaxLength, MinLength } from 'class-validator';
import { IsStrongPassword } from '../../../shared/validation/is-strong-password.decorator';
import { UserRole } from '../../users/entities/user.entity';

const SIGNUP_ROLES = [UserRole.Owner, UserRole.Tenant] as const;

export class SignupDto {
  @ApiProperty({ example: 'c.shannon@mit.com' })
  @IsEmail()
  @Transform(({ value }: { value: string }) => value.trim().toLowerCase())
  email!: string;

  @ApiProperty({ minLength: 12, example: 'Motdepasse!2026' })
  @IsStrongPassword()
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
