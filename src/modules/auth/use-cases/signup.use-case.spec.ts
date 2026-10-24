import { Repository } from 'typeorm';
import { User, UserRole } from '../../users/entities/user.entity';
import { SignupDto } from '../dto/signup.dto';
import { PasswordHasherService } from '../services/password-hasher.service';
import { SignupUseCase } from './signup.use-case';

/** Décrit uniquement ce que le use-case consomme de ses dépendances. */
type UsersRepositoryMock = {
  create: jest.Mock<User, [Partial<User>]>;
  save: jest.Mock<Promise<User>, [User]>;
};

type PasswordHasherMock = {
  hash: jest.Mock<Promise<string>, [string]>;
};

describe('SignupUseCase', () => {
  let users: UsersRepositoryMock;
  let passwordHasher: PasswordHasherMock;
  let useCase: SignupUseCase;

  const dto: SignupDto = {
    email: 'ada@example.com',
    password: 'Motdepasse!2026',
    firstName: 'Ada',
    lastName: 'Lovelace',
    role: UserRole.Owner,
  };

  beforeEach(() => {
    users = {
      create: jest.fn((input: Partial<User>) => input as User),
      save: jest.fn<Promise<User>, [User]>(),
    };
    passwordHasher = {
      hash: jest.fn<Promise<string>, [string]>().mockResolvedValue('hashed'),
    };

    const tokenService = {
      generateEmailVerificationToken: jest
        .fn()
        .mockResolvedValue('verification-token'),
    };

    const mailService = {
      sendVerificationEmail: jest.fn().mockResolvedValue(true),
    };

    useCase = new SignupUseCase(
      users as unknown as Repository<User>,
      passwordHasher as unknown as PasswordHasherService,
      tokenService as unknown as any,
      mailService as unknown as any,
    );
  });

  it('crée un utilisateur avec un mot de passe haché', async () => {
    users.save.mockResolvedValue({ id: 'user-1', ...dto } as unknown as User);

    const result = await useCase.execute(dto);

    expect(result.ok).toBe(true);
    expect(passwordHasher.hash).toHaveBeenCalledWith(dto.password);
    expect(users.create).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'ada@example.com',
        passwordHash: 'hashed',
        lastPasswordChangeAt: expect.any(Date) as Date,
      }),
    );
  });

  it('signale une collision d’email sans lever d’exception', async () => {
    users.save.mockRejectedValue({ code: '23505' });

    const result = await useCase.execute(dto);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('EMAIL_ALREADY_USED');
    }
  });

  it('relance les pannes techniques au lieu de les convertir', async () => {
    users.save.mockRejectedValue(new Error('connexion perdue'));

    await expect(useCase.execute(dto)).rejects.toThrow('connexion perdue');
  });
});
