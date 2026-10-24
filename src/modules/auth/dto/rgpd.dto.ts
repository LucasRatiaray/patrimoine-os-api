import { ApiProperty } from '@nestjs/swagger';
import { IsString, MinLength } from 'class-validator';

export class DeleteAccountDto {
  @ApiProperty({
    description:
      'Mot de passe actuel pour confirmer la suppression définitive du compte',
    example: 'SuperSecret123!',
  })
  @IsString()
  @MinLength(1)
  password!: string;
}
