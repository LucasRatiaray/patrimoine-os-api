import type { CookieOptions, Request } from 'express';

export const REFRESH_COOKIE_NAME = 'refresh_token';

/** Le cookie n'est envoyé qu'aux routes d'authentification. */
const REFRESH_COOKIE_PATH = '/api/v1/auth';

function baseCookieOptions(isProduction: boolean): CookieOptions {
  return {
    httpOnly: true,
    secure: isProduction,
    sameSite: 'strict',
    path: REFRESH_COOKIE_PATH,
  };
}

export function refreshCookieOptions(
  isProduction: boolean,
  maxAgeMs: number,
): CookieOptions {
  return { ...baseCookieOptions(isProduction), maxAge: maxAgeMs };
}

/** Doit reprendre les mêmes options, sinon le navigateur ne l'efface pas. */
export function clearRefreshCookieOptions(
  isProduction: boolean,
): CookieOptions {
  return baseCookieOptions(isProduction);
}

/** Par défaut on répond en cookie : un client qui oublie l'en-tête obtient le
 *  transport le plus sûr, pas le plus permissif. */
export function wantsBodyTransport(request: Request): boolean {
  return request.headers['x-client-type'] === 'mobile';
}

export function readUserAgent(request: Request): string | null {
  return request.headers['user-agent']?.slice(0, 255) ?? null;
}

export function readRefreshToken(
  request: Request,
  bodyToken?: string,
): string | null {
  const cookies: unknown = request.cookies;

  if (typeof cookies === 'object' && cookies !== null) {
    const fromCookie = (cookies as Record<string, unknown>)[
      REFRESH_COOKIE_NAME
    ];

    if (typeof fromCookie === 'string' && fromCookie.length > 0) {
      return fromCookie;
    }
  }

  return bodyToken ?? null;
}
