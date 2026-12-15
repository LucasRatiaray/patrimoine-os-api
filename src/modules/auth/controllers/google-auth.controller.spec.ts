import {
  BadRequestException,
  ForbiddenException,
  HttpException,
} from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { Request, Response } from 'express';
import type { Env } from '../../../core/config/env.config';
import { err, ok } from '../../../shared/result';
import { User, UserRole } from '../../users/entities/user.entity';
import type { GoogleOAuthClient } from '../oauth/google-oauth.client';
import type {
  CompleteGoogleLoginUseCase,
  GoogleSignInUseCase,
} from '../use-cases/google-login.use-cases';
import { GoogleAuthController } from './google-auth.controller';

const jwt = new JwtService({ secret: 'secret-de-test' });

function setup({ enabled = true, production = false } = {}) {
  const google = {
    isEnabled: () => enabled,
    authorizationUrl: jest.fn(
      ({ state }: { state: string }) =>
        `https://google.example/?state=${state}`,
    ),
    identify: jest.fn().mockResolvedValue({ sub: 'google-1' }),
  };
  const signIn = {
    execute: jest.fn().mockResolvedValue(ok({ ticket: 'tic', created: false })),
  };
  const complete = { execute: jest.fn() };
  const env: Partial<Env> = {
    FRONTEND_URL: 'https://app.example.com',
    NODE_ENV: production ? 'production' : 'test',
    REFRESH_TOKEN_TTL_DAYS: 7,
  };
  const controller = new GoogleAuthController(
    google as unknown as GoogleOAuthClient,
    jwt,
    signIn as unknown as GoogleSignInUseCase,
    complete as unknown as CompleteGoogleLoginUseCase,
    { get: (key: keyof Env) => env[key] } as unknown as ConfigService<
      Env,
      true
    >,
  );
  controller['logger'].warn = jest.fn();
  const response = {
    cookie: jest.fn(),
    clearCookie: jest.fn(),
    redirect: jest.fn(),
  };
  return {
    controller,
    google,
    signIn,
    complete,
    response,
    res: response as unknown as Response,
    /** Adresse de la dernière redirection. */
    target: () =>
      new URL((response.redirect.mock.calls as [number, string][])[0][1]),
  };
}

/** Démarre une connexion et renvoie la requête de retour de Google. */
async function started(
  context: ReturnType<typeof setup>,
  role?: UserRole.Owner | UserRole.Tenant,
) {
  await context.controller.start({ role }, context.res);
  const [[, cookie]] = context.response.cookie.mock.calls as [[string, string]];
  const state = context.target().searchParams.get('state') as string;
  context.response.redirect.mockClear();
  return {
    state,
    request: { cookies: { google_oauth: cookie } } as unknown as Request,
  };
}

describe('GoogleAuthController - départ et retour', () => {
  it('garde l’état dans un cookie httpOnly et sécurisé en production', async () => {
    const context = setup({ production: true });
    await context.controller.start({}, context.res);
    expect(context.response.cookie).toHaveBeenCalledWith(
      'google_oauth',
      expect.any(String),
      expect.objectContaining({
        httpOnly: true,
        secure: true,
        sameSite: 'lax',
        path: '/api/v1/auth/google',
      }),
    );
    expect(context.target().origin).toBe('https://google.example');
  });

  it('prévient le site si Google n’est pas configuré', async () => {
    const context = setup({ enabled: false });
    expect(context.controller.providers()).toEqual({ google: false });
    await context.controller.start({}, context.res);
    expect(context.target().hash).toBe('#error=NOT_CONFIGURED');
    expect(context.google.authorizationUrl).not.toHaveBeenCalled();
  });

  it('renvoie un ticket dans le fragment, avec le rôle demandé au départ', async () => {
    const context = setup();
    context.signIn.execute.mockResolvedValue(
      ok({ ticket: 'tic', created: true }),
    );
    const { state, request } = await started(context, UserRole.Tenant);
    await context.controller.callback(
      'code-1',
      state,
      undefined,
      request,
      context.res,
    );

    expect(context.signIn.execute).toHaveBeenCalledWith(
      { sub: 'google-1' },
      UserRole.Tenant,
    );
    const target = context.target();
    expect(target.origin + target.pathname).toBe(
      'https://app.example.com/oauth/callback',
    );
    expect(target.hash).toBe('#ticket=tic&created=1');
    expect(target.search).toBe('');
    expect(context.response.clearCookie).toHaveBeenCalled();
  });

  it('refuse un retour sans le bon état (attaque CSRF)', async () => {
    const context = setup();
    const { state, request } = await started(context);
    const forged = {
      cookies: {
        google_oauth: jwt.sign({ purpose: 'magic_link', state }),
      },
    } as unknown as Request;
    const back = async (
      code: string | undefined,
      received: string | undefined,
      from: Request,
    ) => {
      context.response.redirect.mockClear();
      await context.controller.callback(
        code,
        received,
        undefined,
        from,
        context.res,
      );
      return context.target().hash;
    };

    const refused = '#error=INVALID_STATE';
    expect(await back('code', 'autre-etat', request)).toBe(refused);
    expect(await back('code', undefined, request)).toBe(refused);
    expect(await back(undefined, state, request)).toBe(refused);
    expect(await back('code', state, {} as Request)).toBe(refused);
    expect(await back('code', state, forged)).toBe(refused);
    expect(
      await back('code', state, {
        cookies: { google_oauth: 'illisible' },
      } as unknown as Request),
    ).toBe(refused);
    expect(context.google.identify).not.toHaveBeenCalled();
  });

  it.each([
    ['access_denied', 'ACCESS_DENIED'],
    ['server_error', 'GOOGLE_ERROR'],
  ])('transmet le refus de Google %s', async (providerError, code) => {
    const context = setup();
    const { state, request } = await started(context);
    await context.controller.callback(
      undefined,
      state,
      providerError,
      request,
      context.res,
    );
    expect(context.target().hash).toBe(`#error=${code}`);
  });

  it('ne détaille pas au visiteur un jeton Google refusé', async () => {
    const context = setup();
    const { state, request } = await started(context);
    context.google.identify.mockRejectedValue(new Error('Invalid signature'));
    await context.controller.callback(
      'code',
      state,
      undefined,
      request,
      context.res,
    );
    expect(context.target().hash).toBe('#error=GOOGLE_ERROR');
  });

  it('transmet le refus de connexion au compte', async () => {
    const context = setup();
    const { state, request } = await started(context);
    context.signIn.execute.mockResolvedValue(
      err({ code: 'ACCOUNT_NOT_FOUND' }),
    );
    await context.controller.callback(
      'code',
      state,
      undefined,
      request,
      context.res,
    );
    expect(context.target().hash).toBe('#error=ACCOUNT_NOT_FOUND');
  });
});

describe('GoogleAuthController.completeLogin', () => {
  const tokens = { accessToken: 'acces', refreshToken: 'refresh' };
  const user = Object.assign(new User(), {
    id: 'user-1',
    email: 'ada@example.com',
    role: UserRole.Owner,
    createdAt: new Date(),
    lastPasswordChangeAt: new Date(),
  });
  const request = (headers: Record<string, string> = {}) =>
    ({ headers }) as unknown as Request;

  it('donne le jeton de rafraîchissement en cookie au site web', async () => {
    const { controller, complete, response, res } = setup();
    complete.execute.mockResolvedValue(ok({ user, tokens }));
    const body = await controller.completeLogin(
      { ticket: 'tic' },
      request({ 'user-agent': 'Jest' }),
      res,
    );
    expect(complete.execute).toHaveBeenCalledWith('tic', undefined, 'Jest');
    expect(body).not.toHaveProperty('refreshToken');
    expect(response.cookie).toHaveBeenCalledWith(
      'refresh_token',
      'refresh',
      expect.objectContaining({
        httpOnly: true,
        maxAge: 7 * 24 * 60 * 60 * 1000,
      }),
    );
  });

  it('le donne dans la réponse à l’application mobile', async () => {
    const { controller, complete, response, res } = setup();
    complete.execute.mockResolvedValue(ok({ user, tokens }));
    expect(
      await controller.completeLogin(
        { ticket: 'tic' },
        request({ 'x-client-type': 'mobile' }),
        res,
      ),
    ).toMatchObject(tokens);
    expect(response.cookie).not.toHaveBeenCalled();
  });

  it.each([
    [{ code: 'INVALID_TICKET' }, BadRequestException, 400],
    [{ code: 'ACCOUNT_NOT_ACTIVE' }, ForbiddenException, 403],
    [{ code: 'TWO_FACTOR_REQUIRED' }, HttpException, 401],
    [{ code: 'INVALID_TWO_FACTOR_CODE' }, HttpException, 401],
    [{ code: 'TWO_FACTOR_LOCKED', until: new Date() }, HttpException, 423],
  ])('traduit le refus %j', async (error, type, status) => {
    const { controller, complete, res } = setup();
    complete.execute.mockResolvedValue(err(error));
    const thrown: unknown = await controller
      .completeLogin({ ticket: 'tic' }, request(), res)
      .catch((e: unknown) => e);
    expect(thrown).toBeInstanceOf(type);
    expect((thrown as HttpException).getStatus()).toBe(status);
  });
});
