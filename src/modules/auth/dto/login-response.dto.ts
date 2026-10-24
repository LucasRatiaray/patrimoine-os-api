import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { UserResponseDto } from './user-response.dto';

export class LoginResponseDto {
  @ApiProperty({
    description:
      "Token d'accès JWT, à envoyer en en-tête Authorization: Bearer",
  })
  accessToken!: string;

  @ApiPropertyOptional({
    description:
      'Renvoyé uniquement aux clients mobiles (en-tête X-Client-Type: mobile). Sur le web il est posé dans un cookie httpOnly.',
  })
  refreshToken?: string;

  @ApiPropertyOptional({
    description: 'Profil utilisateur connecté',
    type: () => UserResponseDto,
  })
  user?: UserResponseDto;
}
