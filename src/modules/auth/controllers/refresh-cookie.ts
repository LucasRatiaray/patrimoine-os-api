import type { CookieOptions, Request } from 'express';

export const REFRESH_COOKIE_NAME = 'refresh_token';

/** Le cookie n'est envoyé qu'aux routes d'authentification. */
const REFRESH_COOKIE_PATH = '/api/v1/auth';

export function refreshCookieOptions(
  isProduction: boolean,
  maxAgeMs: number,
): CookieOptions {
  return {
    httpOnly: true,
    secure: isProduction,
    sameSite: 'strict',
    path: REFRESH_COOKIE_PATH,
    maxAge: maxAgeMs,
  };
}

/** Par défaut on répond en cookie : un client qui oublie l'en-tête obtient le
 *  transport le plus sûr, pas le plus permissif. */
export function wantsBodyTransport(request: Request): boolean {
  return request.headers['x-client-type'] === 'mobile';
}

export function readUserAgent(request: Request): string | null {
  return request.headers['user-agent']?.slice(0, 255) ?? null;
}
