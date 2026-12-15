import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsIn, IsString, Length, MaxLength } from 'class-validator';

/** Objets proposés par le formulaire, et leur libellé dans l'e-mail reçu. */
export const CONTACT_SUBJECTS = {
  rgpd: 'Exercice des droits RGPD',
  technique: 'Support technique',
  gestion: 'Baux et quittances',
  autre: 'Autre demande',
} as const;

export type ContactSubject = keyof typeof CONTACT_SUBJECTS;

const SUBJECT_KEYS = Object.keys(CONTACT_SUBJECTS) as ContactSubject[];

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class ContactMessageDto {
  @ApiProperty({ example: 'Alice Martin' })
  @Transform(trim)
  @IsString()
  @Length(2, 100, { message: 'Indiquez votre nom (2 à 100 caractères).' })
  name!: string;

  @ApiProperty({ example: 'alice.martin@example.com' })
  @Transform(trim)
  @IsEmail({}, { message: 'Indiquez une adresse e-mail valide.' })
  @MaxLength(255)
  email!: string;

  @ApiProperty({ enum: SUBJECT_KEYS })
  @IsIn(SUBJECT_KEYS, { message: 'Choisissez un objet de la liste.' })
  subject!: ContactSubject;

  @ApiProperty({ example: 'Je souhaite obtenir une copie de mes données.' })
  @Transform(trim)
  @IsString()
  @Length(10, 5000, {
    message: 'Votre message doit contenir entre 10 et 5000 caractères.',
  })
  message!: string;
}
