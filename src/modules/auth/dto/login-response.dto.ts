import { ApiProperty } from '@nestjs/swagger';

export class LoginResponseDto {
  @ApiProperty({
    description:
      "Token d'accès JWT, à envoyer en en-tête Authorization: Bearer",
  })
  accessToken!: string;
}
