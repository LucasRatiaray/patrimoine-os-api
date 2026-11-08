import { Repository } from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { RefreshToken } from '../entities/refresh-token.entity';
import { PasswordHasherService } from '../services/password-hasher.service';
import { DeleteAccountUseCase } from './delete-account.use-case';

describe('DeleteAccountUseCase', () => {
  let useCase: DeleteAccountUseCase;
  let users: { createQueryBuilder: jest.Mock; delete: jest.Mock };
  let refreshTokens: { delete: jest.Mock };
  let passwordHasher: { verify: jest.Mock };

  beforeEach(() => {
    users = {
      createQueryBuilder: jest.fn(),
      delete: jest.fn().mockResolvedValue({ affected: 1 }),
    };
    refreshTokens = {
      delete: jest.fn().mockResolvedValue({ affected: 2 }),
    };
    passwordHasher = {
      verify: jest.fn(),
    };
    useCase = new DeleteAccountUseCase(
      users as unknown as Repository<User>,
      refreshTokens as unknown as Repository<RefreshToken>,
      passwordHasher as unknown as PasswordHasherService,
    );
  });

  it('supprime définitivement le compte et ses tokens si le mot de passe est valide', async () => {
    const qb = {
      addSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      getOne: jest.fn().mockResolvedValue({
        id: 'user-1',
        passwordHash: 'hashed-secret',
      }),
    };
    users.createQueryBuilder.mockReturnValue(qb);
    passwordHasher.verify.mockResolvedValue(true);

    const result = await useCase.execute('user-1', 'Password!123');

    expect(result.ok).toBe(true);
    expect(passwordHasher.verify).toHaveBeenCalledWith(
      'hashed-secret',
      'Password!123',
    );
    expect(refreshTokens.delete).toHaveBeenCalledWith({ userId: 'user-1' });
    expect(users.delete).toHaveBeenCalledWith('user-1');
  });

  it('refuse la suppression si le mot de passe est erroné', async () => {
    const qb = {
      addSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      getOne: jest.fn().mockResolvedValue({
        id: 'user-1',
        passwordHash: 'hashed-secret',
      }),
    };
    users.createQueryBuilder.mockReturnValue(qb);
    passwordHasher.verify.mockResolvedValue(false);

    const result = await useCase.execute('user-1', 'WrongPassword');

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('INVALID_PASSWORD');
    }
    expect(users.delete).not.toHaveBeenCalled();
  });
});
