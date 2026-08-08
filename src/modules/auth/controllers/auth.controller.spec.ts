import {
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import type { Request, Response } from 'express';
import { err, ok } from '../../../shared/result';
import { User, UserRole } from '../../users/entities/user.entity';
import { LoginDto } from '../dto/login.dto';
import { SignupDto } from '../dto/signup.dto';
import type { AuthenticatedUser } from '../types/authenticated-user';
import { GetMeUseCase } from '../use-cases/get-me.use-case';
import { LoginUseCase } from '../use-cases/login.use-case';
import { SignupUseCase } from '../use-cases/signup.use-case';
import { AuthController } from './auth.controller';

describe('AuthController', () => {
  let controller: AuthController;
  let signupUseCase: { execute: jest.Mock };
  let loginUseCase: { execute: jest.Mock };
  let getMeUseCase: { execute: jest.Mock };
  let response: { cookie: jest.Mock };

  /** Requête minimale : le controller ne lit que deux en-têtes. */
  function makeRequest(headers: Record<string, string> = {}): Request {
    return { headers } as unknown as Request;
  }

  const current: AuthenticatedUser = {
    id: 'user-1',
    role: UserRole.Owner,
  };

  const dto: SignupDto = {
    email: 'ada@example.com',
    password: 'Motdepasse!2026',
    firstName: 'Ada',
    lastName: 'Lovelace',
    role: UserRole.Owner,
  };

  const loginDto: LoginDto = {
    email: 'ada@example.com',
    password: 'Motdepasse!2026',
  };

  /** Récupère l'exception levée pour pouvoir inspecter son code HTTP. */
  async function captureError(promise: Promise<unknown>): Promise<unknown> {
    return promise.then(
      () => {
        throw new Error('une exception était attendue');
      },
      (error: unknown) => error,
    );
  }

  beforeEach(async () => {
    signupUseCase = { execute: jest.fn() };
    loginUseCase = { execute: jest.fn() };
    getMeUseCase = { execute: jest.fn() };
    response = { cookie: jest.fn() };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        { provide: SignupUseCase, useValue: signupUseCase },
        { provide: LoginUseCase, useValue: loginUseCase },
        { provide: GetMeUseCase, useValue: getMeUseCase },
        {
          provide: ConfigService,
          useValue: {
            get: (key: string) =>
              key === 'REFRESH_TOKEN_TTL_DAYS' ? 7 : 'development',
          },
        },
      ],
    }).compile();

    controller = module.get<AuthController>(AuthController);
  });

  it('expose l’utilisateur créé sans son mot de passe haché', async () => {
    signupUseCase.execute.mockResolvedValue(
      ok({
        id: 'user-1',
        ...dto,
        passwordHash: 'ne-doit-pas-sortir',
        emailVerifiedAt: null,
      } as unknown as User),
    );

    const response = await controller.signup(dto);

    expect(response.id).toBe('user-1');
    expect(response).not.toHaveProperty('passwordHash');
    expect(response).not.toHaveProperty('password');
  });

  it('traduit une collision d’email en 409', async () => {
    signupUseCase.execute.mockResolvedValue(
      err({ code: 'EMAIL_ALREADY_USED' }),
    );

    await expect(controller.signup(dto)).rejects.toThrow(ConflictException);
  });

  it('pose le refresh en cookie httpOnly et ne le met pas dans le corps', async () => {
    loginUseCase.execute.mockResolvedValue(
      ok({ accessToken: 'jeton-signé', refreshToken: 'refresh-brut' }),
    );

    const body = await controller.login(
      loginDto,
      makeRequest(),
      response as unknown as Response,
    );

    // Le renvoyer aussi dans le corps le rendrait lisible en JavaScript,
    // ce qui annulerait la protection du httpOnly.
    expect(body).toEqual({ accessToken: 'jeton-signé' });
    expect(response.cookie).toHaveBeenCalledWith(
      'refresh_token',
      'refresh-brut',
      expect.objectContaining({
        httpOnly: true,
        sameSite: 'strict',
        path: '/api/v1/auth',
      }) as object,
    );
  });

  it('renvoie le refresh dans le corps pour un client mobile', async () => {
    loginUseCase.execute.mockResolvedValue(
      ok({ accessToken: 'jeton-signé', refreshToken: 'refresh-brut' }),
    );

    const body = await controller.login(
      loginDto,
      makeRequest({ 'x-client-type': 'mobile' }),
      response as unknown as Response,
    );

    expect(body).toEqual({
      accessToken: 'jeton-signé',
      refreshToken: 'refresh-brut',
    });
    expect(response.cookie).not.toHaveBeenCalled();
  });

  it('tronque un user-agent démesuré avant de le transmettre', async () => {
    loginUseCase.execute.mockResolvedValue(
      ok({ accessToken: 'jeton-signé', refreshToken: 'refresh-brut' }),
    );

    await controller.login(
      loginDto,
      makeRequest({ 'user-agent': 'x'.repeat(10_000) }),
      response as unknown as Response,
    );

    // La colonne fait 255 caractères et l'en-tête vient du client :
    // sans troncature, un curl suffirait à provoquer un 500.
    const [, userAgent] = loginUseCase.execute.mock.calls[0] as [
      unknown,
      string,
    ];
    expect(userAgent).toHaveLength(255);
  });

  it('traduit des identifiants invalides en 401', async () => {
    loginUseCase.execute.mockResolvedValue(
      err({ code: 'INVALID_CREDENTIALS' }),
    );

    await expect(
      controller.login(
        loginDto,
        makeRequest(),
        response as unknown as Response,
      ),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('traduit un compte verrouillé en 423 et annonce la date de déverrouillage', async () => {
    const until = new Date('2026-08-05T17:00:00.000Z');
    loginUseCase.execute.mockResolvedValue(
      err({ code: 'ACCOUNT_LOCKED', until }),
    );

    const error = await captureError(
      controller.login(
        loginDto,
        makeRequest(),
        response as unknown as Response,
      ),
    );

    // Nest ne fournit pas de LockedException : le code est passé explicitement.
    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getStatus()).toBe(HttpStatus.LOCKED);
    expect((error as HttpException).message).toContain(until.toISOString());
  });

  it('traduit un compte inactif en 403', async () => {
    loginUseCase.execute.mockResolvedValue(err({ code: 'ACCOUNT_NOT_ACTIVE' }));

    await expect(
      controller.login(
        loginDto,
        makeRequest(),
        response as unknown as Response,
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('expose le profil de l’utilisateur authentifié, sans son hash', async () => {
    getMeUseCase.execute.mockResolvedValue(
      ok({
        id: 'user-1',
        email: 'ada@example.com',
        firstName: 'Ada',
        lastName: 'Lovelace',
        role: UserRole.Owner,
        passwordHash: 'ne-doit-pas-sortir',
        emailVerifiedAt: null,
      } as unknown as User),
    );

    const response = await controller.me(current);

    expect(getMeUseCase.execute).toHaveBeenCalledWith('user-1');
    expect(response.email).toBe('ada@example.com');
    expect(response).not.toHaveProperty('passwordHash');
  });

  it('traduit un utilisateur disparu en 401, pas en 404', async () => {
    getMeUseCase.execute.mockResolvedValue(err({ code: 'USER_NOT_FOUND' }));

    const error = await captureError(controller.me(current));

    // Le token est cryptographiquement valide mais l'identité n'a plus cours :
    // c'est l'authentification qui échoue, pas la ressource qui manque.
    expect(error).toBeInstanceOf(UnauthorizedException);
    expect((error as UnauthorizedException).getStatus()).toBe(
      HttpStatus.UNAUTHORIZED,
    );
  });
});
