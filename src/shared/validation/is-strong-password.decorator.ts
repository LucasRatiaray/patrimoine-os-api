import { applyDecorators } from '@nestjs/common';
import { IsString, Matches, MaxLength, MinLength } from 'class-validator';

/**
 * Politique de mot de passe (recommandation CNIL) : au moins 12 caractères,
 * avec lettres, chiffres et symboles. À appliquer partout où l'utilisateur
 * choisit un mot de passe (inscription, réinitialisation).
 */
export const IsStrongPassword = () =>
  applyDecorators(
    IsString(),
    MinLength(12, {
      message: 'Le mot de passe doit contenir au moins 12 caractères.',
    }),
    MaxLength(128),
    Matches(/[a-zA-Z]/, {
      message: 'Le mot de passe doit contenir au moins une lettre.',
    }),
    Matches(/\d/, {
      message: 'Le mot de passe doit contenir au moins un chiffre.',
    }),
    Matches(/[^a-zA-Z0-9]/, {
      message: 'Le mot de passe doit contenir au moins un symbole.',
    }),
  );
