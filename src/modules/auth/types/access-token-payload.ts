import type { UserRole } from '../../users/entities/user.entity';

export type AccessTokenPayload = { sub: string; role: UserRole };

/**
 * Tous les jetons (accès, vérification d'email, reset, lien magique, ticket
 * Google, état OAuth) sont signés avec le même secret. Seul le jeton d'accès
 * n'a pas de `purpose` : tout jeton qui en porte un est un jeton à usage
 * restreint et ne doit jamais authentifier une requête.
 */
export function isAccessTokenPayload(
  payload: unknown,
): payload is AccessTokenPayload {
  if (typeof payload !== 'object' || payload === null) return false;
  const candidate = payload as Record<string, unknown>;
  return (
    !('purpose' in candidate) &&
    typeof candidate.sub === 'string' &&
    typeof candidate.role === 'string'
  );
}
