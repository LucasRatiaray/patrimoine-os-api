import { ApiProperty } from '@nestjs/swagger';
import { User } from '../../users/entities/user.entity';

export class UserResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  email!: string;

  @ApiProperty()
  firstName!: string;

  @ApiProperty()
  lastName!: string;

  @ApiProperty({ enum: ['admin', 'owner', 'tenant'] })
  role!: string;

  @ApiProperty({ nullable: true, type: String })
  emailVerifiedAt!: Date | null;

  @ApiProperty({ type: Boolean })
  twoFactorEnabled!: boolean;

  @ApiProperty({
    type: Boolean,
    description:
      'Faux pour un compte sans mot de passe (créé avec Google) : la suppression se confirme par e-mail.',
  })
  hasPassword!: boolean;

  static fromEntity(user: User): UserResponseDto {
    return {
      id: user.id,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      role: user.role,
      emailVerifiedAt: user.emailVerifiedAt,
      twoFactorEnabled: user.twoFactorEnabled ?? false,
      hasPassword: user.passwordSet ?? true,
    };
  }
}
