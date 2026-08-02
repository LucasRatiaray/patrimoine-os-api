import { ConflictException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { err, ok } from '../../../shared/result';
import { User, UserRole } from '../../users/entities/user.entity';
import { SignupDto } from '../dto/signup.dto';
import { SignupUseCase } from '../use-cases/signup.use-case';
import { AuthController } from './auth.controller';

describe('AuthController', () => {
  let controller: AuthController;
  let signupUseCase: { execute: jest.Mock };

  const dto: SignupDto = {
    email: 'ada@example.com',
    password: 'Motdepasse!2026',
    firstName: 'Ada',
    lastName: 'Lovelace',
    role: UserRole.Owner,
  };

  beforeEach(async () => {
    signupUseCase = { execute: jest.fn() };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [{ provide: SignupUseCase, useValue: signupUseCase }],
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
});
