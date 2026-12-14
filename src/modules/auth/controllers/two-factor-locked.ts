import { HttpException, HttpStatus } from '@nestjs/common';

/**
 * Réponse quand trop de codes TOTP faux ont été saisis pour le compte.
 * Le message évite « deux facteurs » : le front y lit une demande de code.
 */
export function twoFactorLockedException(
  until: Date,
  now: Date = new Date(),
): HttpException {
  const minutes = Math.max(
    1,
    Math.ceil((until.getTime() - now.getTime()) / 60_000),
  );
  return new HttpException(
    {
      code: 'TWO_FACTOR_LOCKED',
      message: `Trop de codes d’authentification invalides. Réessayez dans ${minutes} minute${minutes > 1 ? 's' : ''}.`,
      until: until.toISOString(),
    },
    HttpStatus.LOCKED,
  );
}
