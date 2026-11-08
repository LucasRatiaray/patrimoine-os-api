import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MinLength } from 'class-validator';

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

export class ConfirmAccountDeletionDto {
  @ApiProperty({
    description: 'Jeton reçu dans le lien de confirmation par e-mail',
  })
  @IsString()
  @IsNotEmpty()
  token!: string;
}
