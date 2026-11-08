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
import { RefreshUseCase } from '../use-cases/refresh.use-case';
import { SignupUseCase } from '../use-cases/signup.use-case';
import { AuthController } from './auth.controller';
import { LogoutUseCase } from '../use-cases/logout.use-case';
import { VerifyEmailUseCase } from '../use-cases/verify-email.use-case';
import { ForgotPasswordUseCase } from '../use-cases/forgot-password.use-case';
import { ResetPasswordUseCase } from '../use-cases/reset-password.use-case';
import { ResendVerificationUseCase } from '../use-cases/resend-verification.use-case';
import {
  SetupTwoFactorUseCase,
  EnableTwoFactorUseCase,
  DisableTwoFactorUseCase,
} from '../use-cases/two-factor.use-cases';
import { ExportUserDataUseCase } from '../use-cases/export-user-data.use-case';
import {
  ConfirmAccountDeletionUseCase,
  DeleteAccountUseCase,
  RequestAccountDeletionUseCase,
} from '../use-cases/delete-account.use-case';
import { RequestMagicLinkUseCase } from '../use-cases/request-magic-link.use-case';
import { VerifyMagicLinkUseCase } from '../use-cases/verify-magic-link.use-case';

describe('AuthController', () => {
  let controller: AuthController;
  let signupUseCase: { execute: jest.Mock };
  let loginUseCase: { execute: jest.Mock };
  let getMeUseCase: { execute: jest.Mock };
  let refreshUseCase: { execute: jest.Mock };
  let logoutUseCase: { execute: jest.Mock };
  let exportUserDataUseCase: { execute: jest.Mock };
  let deleteAccountUseCase: { execute: jest.Mock };
  let requestMagicLinkUseCase: { execute: jest.Mock };
  let verifyMagicLinkUseCase: { execute: jest.Mock };
  let response: { cookie: jest.Mock; clearCookie: jest.Mock };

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
    refreshUseCase = { execute: jest.fn() };
    logoutUseCase = { execute: jest.fn() };
    exportUserDataUseCase = { execute: jest.fn() };
    deleteAccountUseCase = { execute: jest.fn() };
    requestMagicLinkUseCase = {
      execute: jest.fn().mockResolvedValue(ok(undefined)),
    };
    verifyMagicLinkUseCase = { execute: jest.fn() };
    response = { cookie: jest.fn(), clearCookie: jest.fn() };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        { provide: SignupUseCase, useValue: signupUseCase },
        { provide: LoginUseCase, useValue: loginUseCase },
        { provide: LogoutUseCase, useValue: logoutUseCase },
        { provide: GetMeUseCase, useValue: getMeUseCase },
        { provide: RefreshUseCase, useValue: refreshUseCase },
        { provide: VerifyEmailUseCase, useValue: { execute: jest.fn() } },
        { provide: ForgotPasswordUseCase, useValue: { execute: jest.fn() } },
        { provide: ResetPasswordUseCase, useValue: { execute: jest.fn() } },
        {
          provide: ResendVerificationUseCase,
          useValue: { execute: jest.fn() },
        },
        {
          provide: SetupTwoFactorUseCase,
          useValue: { execute: jest.fn() },
        },
        {
          provide: EnableTwoFactorUseCase,
          useValue: { execute: jest.fn() },
        },
        {
          provide: DisableTwoFactorUseCase,
          useValue: { execute: jest.fn() },
        },
        {
          provide: ExportUserDataUseCase,
          useValue: exportUserDataUseCase,
        },
        {
          provide: DeleteAccountUseCase,
          useValue: deleteAccountUseCase,
        },
        {
          provide: RequestAccountDeletionUseCase,
          useValue: { execute: jest.fn() },
        },
        {
          provide: ConfirmAccountDeletionUseCase,
          useValue: { execute: jest.fn() },
        },
        {
          provide: RequestMagicLinkUseCase,
          useValue: requestMagicLinkUseCase,
        },
        {
          provide: VerifyMagicLinkUseCase,
          useValue: verifyMagicLinkUseCase,
        },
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

  it('traduit un email non vérifié en 403', async () => {
    loginUseCase.execute.mockResolvedValue(err({ code: 'EMAIL_NOT_VERIFIED' }));

    await expect(
      controller.login(
        loginDto,
        makeRequest(),
        response as unknown as Response,
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('traduit un mot de passe expiré en 403', async () => {
    loginUseCase.execute.mockResolvedValue(err({ code: 'PASSWORD_EXPIRED' }));

    await expect(
      controller.login(
        loginDto,
        makeRequest(),
        response as unknown as Response,
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('renouvelle la paire à partir du cookie', async () => {
    refreshUseCase.execute.mockResolvedValue(
      ok({ accessToken: 'nouvel-acces', refreshToken: 'nouveau-refresh' }),
    );
    const request = makeRequest();
    (request as unknown as { cookies: Record<string, string> }).cookies = {
      refresh_token: 'ancien-refresh',
    };

    const body = await controller.refresh(
      {},
      request,
      response as unknown as Response,
    );

    expect(refreshUseCase.execute).toHaveBeenCalledWith('ancien-refresh', null);
    expect(body).toEqual({ accessToken: 'nouvel-acces' });
  });

  it('refuse un appel sans token, sans solliciter le use-case', async () => {
    await expect(
      controller.refresh({}, makeRequest(), response as unknown as Response),
    ).rejects.toThrow(UnauthorizedException);

    expect(refreshUseCase.execute).not.toHaveBeenCalled();
  });

  it('répond la même chose à un rejeu qu’à un token inconnu', async () => {
    const messages: string[] = [];

    for (const code of ['TOKEN_REUSED', 'INVALID_REFRESH_TOKEN']) {
      refreshUseCase.execute.mockResolvedValue(err({ code }));

      const error = await captureError(
        controller.refresh(
          { refreshToken: 'peu-importe' },
          makeRequest({ 'x-client-type': 'mobile' }),
          response as unknown as Response,
        ),
      );

      expect(error).toBeInstanceOf(UnauthorizedException);
      messages.push((error as UnauthorizedException).message);
    }

    // Signaler la détection renseignerait l'attaquant sur l'état de son vol.
    expect(messages[0]).toBe(messages[1]);
    expect(response.clearCookie).toHaveBeenCalledTimes(2);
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

  it('révoque le token du cookie et efface le cookie', async () => {
    const request = makeRequest();
    (request as unknown as { cookies: Record<string, string> }).cookies = {
      refresh_token: 'refresh-brut',
    };

    await controller.logout({}, request, response as unknown as Response);

    expect(logoutUseCase.execute).toHaveBeenCalledWith('refresh-brut');
    expect(response.clearCookie).toHaveBeenCalledWith(
      'refresh_token',
      expect.objectContaining({ path: '/api/v1/auth' }) as object,
    );
  });

  it('répond sans erreur à un logout sans token', async () => {
    await expect(
      controller.logout({}, makeRequest(), response as unknown as Response),
    ).resolves.toBeUndefined();

    expect(logoutUseCase.execute).not.toHaveBeenCalled();
  });

  it('exporte les données personnelles de l’utilisateur authentifié (Art. 20 RGPD)', async () => {
    const mockExport = {
      exportDate: '2026-10-24T12:00:00.000Z',
      rgpdNotice: 'Notice RGPD',
      user: { id: 'user-1', email: 'ada@example.com' },
    };
    exportUserDataUseCase.execute.mockResolvedValue(ok(mockExport));

    const result = await controller.exportMyData({
      id: 'user-1',
      role: UserRole.Owner,
    });

    expect(result).toEqual(mockExport);
    expect(exportUserDataUseCase.execute).toHaveBeenCalledWith('user-1');
  });

  it('supprime définitivement le compte et efface le cookie refresh (Art. 17 RGPD)', async () => {
    deleteAccountUseCase.execute.mockResolvedValue(ok(undefined));

    const result = await controller.deleteMyAccount(
      { id: 'user-1', role: UserRole.Owner },
      { password: 'Password!123' },
      response as unknown as Response,
    );

    expect(result.message).toContain('définitivement supprimés');
    expect(deleteAccountUseCase.execute).toHaveBeenCalledWith(
      'user-1',
      'Password!123',
    );
    expect(response.clearCookie).toHaveBeenCalled();
  });

  it('demande un lien magique de connexion', async () => {
    const result = await controller.requestMagicLink({
      email: 'ada@example.com',
    });
    expect(result.message).toContain('lien de connexion magique');
    expect(requestMagicLinkUseCase.execute).toHaveBeenCalledWith(
      'ada@example.com',
    );
  });

  it('vérifie un lien magique et connecte l’utilisateur', async () => {
    verifyMagicLinkUseCase.execute.mockResolvedValue(
      ok({
        user: {
          id: 'user-1',
          email: 'ada@example.com',
          firstName: 'Ada',
          lastName: 'Lovelace',
          role: UserRole.Owner,
          emailVerifiedAt: new Date(),
          twoFactorEnabled: false,
        },
        tokens: { accessToken: 'acc-token', refreshToken: 'ref-token' },
      }),
    );

    const result = await controller.verifyMagicLink(
      { token: 'valid-magic-token' },
      makeRequest(),
      response as unknown as Response,
    );

    expect(result.accessToken).toBe('acc-token');
    expect(result.user?.email).toBe('ada@example.com');
  });
});
