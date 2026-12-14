import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { UserRole } from '../../users/entities/user.entity';
import type { RequestWithUser } from '../types/authenticated-user';
import { AccessTokenGuard } from './access-token.guard';

/** Décrit uniquement ce que le guard consomme de ses dépendances. */
type ReflectorMock = {
  getAllAndOverride: jest.Mock<boolean | undefined, [string, unknown[]]>;
};

type JwtServiceMock = {
  verifyAsync: jest.Mock<Promise<unknown>, [string]>;
};

/**
 * Fabrique un ExecutionContext minimal. Le guard n'utilise que getHandler,
 * getClass et la requête HTTP — inutile de monter un module Nest.
 */
function makeContext(headers: Record<string, string> = {}): {
  context: ExecutionContext;
  request: RequestWithUser;
} {
  const request = { headers } as unknown as RequestWithUser;

  const context = {
    getHandler: () => jest.fn(),
    getClass: () => class {},
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;

  return { context, request };
}

describe('AccessTokenGuard', () => {
  let reflector: ReflectorMock;
  let jwt: JwtServiceMock;
  let guard: AccessTokenGuard;

  beforeEach(() => {
    reflector = {
      getAllAndOverride: jest
        .fn<boolean | undefined, [string, unknown[]]>()
        .mockReturnValue(undefined),
    };
    jwt = { verifyAsync: jest.fn<Promise<unknown>, [string]>() };

    guard = new AccessTokenGuard(
      jwt as unknown as JwtService,
      reflector as unknown as Reflector,
    );
  });

  it('laisse passer une route @Public() sans vérifier de token', async () => {
    reflector.getAllAndOverride.mockReturnValue(true);
    const { context } = makeContext();

    await expect(guard.canActivate(context)).resolves.toBe(true);

    // Aucune vérification cryptographique : c'est ce qui rend le signup
    // et le health check accessibles sans identité.
    expect(jwt.verifyAsync).not.toHaveBeenCalled();
  });

  it('refuse une requête sans en-tête Authorization', async () => {
    const { context } = makeContext();

    await expect(guard.canActivate(context)).rejects.toThrow(
      UnauthorizedException,
    );
    expect(jwt.verifyAsync).not.toHaveBeenCalled();
  });

  it('refuse un en-tête dont le schéma n’est pas Bearer', async () => {
    const { context } = makeContext({
      authorization: 'Basic YWRhOnNlY3JldA==',
    });

    await expect(guard.canActivate(context)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('accepte le schéma en minuscules, insensible à la casse (RFC 7235)', async () => {
    jwt.verifyAsync.mockResolvedValue({ sub: 'user-1', role: UserRole.Owner });
    const { context } = makeContext({ authorization: 'bearer jeton-valide' });

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(jwt.verifyAsync).toHaveBeenCalledWith('jeton-valide');
  });

  it('refuse un token invalide ou expiré', async () => {
    jwt.verifyAsync.mockRejectedValue(new Error('jwt expired'));
    const { context } = makeContext({ authorization: 'Bearer jeton-pourri' });

    await expect(guard.canActivate(context)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('renvoie le même message qu’il soit expiré, mal formé ou absent', async () => {
    jwt.verifyAsync.mockRejectedValue(new Error('invalid signature'));

    const sansEnTete = await guard
      .canActivate(makeContext().context)
      .catch((error: UnauthorizedException) => error.message);

    const tokenInvalide = await guard
      .canActivate(makeContext({ authorization: 'Bearer x' }).context)
      .catch((error: UnauthorizedException) => error.message);

    // Distinguer les causes renseignerait gratuitement un attaquant sur
    // l'état de ses tentatives.
    expect(sansEnTete).toBe(tokenInvalide);
  });

  it('attache l’identité issue des claims à la requête', async () => {
    jwt.verifyAsync.mockResolvedValue({ sub: 'user-1', role: UserRole.Tenant });
    const { context, request } = makeContext({
      authorization: 'Bearer jeton-valide',
    });

    await expect(guard.canActivate(context)).resolves.toBe(true);

    // `sub` devient `id` : le reste de l'application ne connaît pas le JWT.
    expect(request.user).toEqual({ id: 'user-1', role: UserRole.Tenant });
  });

  it.each([
    'verify_email',
    'reset_password',
    'magic_link',
    'google_oauth_state',
  ])(
    'refuse un jeton à usage restreint (%s) présenté comme jeton d’accès',
    async (purpose) => {
      jwt.verifyAsync.mockResolvedValue({
        sub: 'user-1',
        email: 'ada@example.com',
        purpose,
      });
      const { context } = makeContext({ authorization: 'Bearer lien-email' });

      await expect(guard.canActivate(context)).rejects.toThrow(
        UnauthorizedException,
      );
    },
  );
});
