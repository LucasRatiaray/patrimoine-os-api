import {
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  UnauthorizedException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { err, ok } from '../../../shared/result';
import { User, UserRole } from '../../users/entities/user.entity';
import { LoginDto } from '../dto/login.dto';
import { SignupDto } from '../dto/signup.dto';
import { LoginUseCase } from '../use-cases/login.use-case';
import { SignupUseCase } from '../use-cases/signup.use-case';
import { AuthController } from './auth.controller';

describe('AuthController', () => {
  let controller: AuthController;
  let signupUseCase: { execute: jest.Mock };
  let loginUseCase: { execute: jest.Mock };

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

    const module: TestingModule = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        { provide: SignupUseCase, useValue: signupUseCase },
        { provide: LoginUseCase, useValue: loginUseCase },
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

  it('renvoie le token quand la connexion réussit', async () => {
    loginUseCase.execute.mockResolvedValue(ok({ accessToken: 'jeton-signé' }));

    const response = await controller.login(loginDto);

    expect(response).toEqual({ accessToken: 'jeton-signé' });
  });

  it('traduit des identifiants invalides en 401', async () => {
    loginUseCase.execute.mockResolvedValue(
      err({ code: 'INVALID_CREDENTIALS' }),
    );

    await expect(controller.login(loginDto)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('traduit un compte verrouillé en 423 et annonce la date de déverrouillage', async () => {
    const until = new Date('2026-08-05T17:00:00.000Z');
    loginUseCase.execute.mockResolvedValue(
      err({ code: 'ACCOUNT_LOCKED', until }),
    );

    const error = await captureError(controller.login(loginDto));

    // Nest ne fournit pas de LockedException : le code est passé explicitement.
    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getStatus()).toBe(HttpStatus.LOCKED);
    expect((error as HttpException).message).toContain(until.toISOString());
  });

  it('traduit un compte inactif en 403', async () => {
    loginUseCase.execute.mockResolvedValue(err({ code: 'ACCOUNT_NOT_ACTIVE' }));

    await expect(controller.login(loginDto)).rejects.toThrow(
      ForbiddenException,
    );
  });
});
