import type { Repository } from 'typeorm';
import type { User } from '../../users/entities/user.entity';
import type { RefreshToken } from '../entities/refresh-token.entity';
import type { TokenService } from '../services/token.service';
import { ResetPasswordUseCase } from './reset-password.use-case';

describe('ResetPasswordUseCase', () => {
  const iat = Math.floor(Date.now() / 1000);
  let queryBuilder: {
    addSelect: jest.Mock;
    where: jest.Mock;
    getOne: jest.Mock;
  };
  let users: { createQueryBuilder: jest.Mock; save: jest.Mock };
  let refreshTokens: { update: jest.Mock };
  let hasher: { hash: jest.Mock; verify: jest.Mock };
  let useCase: ResetPasswordUseCase;

  const givenUser = (lastPasswordChangeAt: Date, passwordSet = true) =>
    queryBuilder.getOne.mockResolvedValue({
      id: 'user-1',
      passwordHash: 'old-hash',
      passwordSet,
      lastPasswordChangeAt,
    });
  const changedBeforeLink = () => new Date((iat - 60) * 1000);

  beforeEach(() => {
    queryBuilder = {
      addSelect: jest.fn(() => queryBuilder),
      where: jest.fn(() => queryBuilder),
      getOne: jest.fn().mockResolvedValue(null),
    };
    users = {
      createQueryBuilder: jest.fn(() => queryBuilder),
      save: jest.fn(),
    };
    refreshTokens = { update: jest.fn().mockResolvedValue({ affected: 2 }) };
    hasher = {
      hash: jest.fn().mockResolvedValue('new-hash'),
      verify: jest.fn().mockResolvedValue(false),
    };
    useCase = new ResetPasswordUseCase(
      users as unknown as Repository<User>,
      refreshTokens as unknown as Repository<RefreshToken>,
      hasher,
      {
        verifyPasswordResetToken: jest
          .fn()
          .mockResolvedValue({ sub: 'user-1', email: 'a@b.fr', iat }),
      } as unknown as TokenService,
    );
  });

  it('change le mot de passe et révoque toutes les sessions', async () => {
    givenUser(changedBeforeLink());

    const result = await useCase.execute('token', 'NouveauMotDePasse1!');

    expect(result.ok).toBe(true);
    expect(queryBuilder.addSelect).toHaveBeenCalledWith('user.passwordHash');
    expect(hasher.verify).toHaveBeenCalledWith(
      'old-hash',
      'NouveauMotDePasse1!',
    );
    expect(users.save).toHaveBeenCalledWith(
      expect.objectContaining({ passwordHash: 'new-hash' }),
    );
    const [criteria, changes] = refreshTokens.update.mock.calls[0] as [
      { userId: string },
      { revokedAt: Date },
    ];
    expect(criteria.userId).toBe('user-1');
    expect(changes.revokedAt).toBeInstanceOf(Date);
  });

  it('refuse de remettre le mot de passe actuel', async () => {
    givenUser(changedBeforeLink());
    hasher.verify.mockResolvedValue(true);

    const result = await useCase.execute('token', 'AncienMotDePasse1!');

    expect(result).toEqual({ ok: false, error: { code: 'SAME_PASSWORD' } });
    expect(hasher.hash).not.toHaveBeenCalled();
    expect(users.save).not.toHaveBeenCalled();
    expect(refreshTokens.update).not.toHaveBeenCalled();
  });

  it('ne compare pas avec le mot de passe aléatoire d’un compte créé par Google', async () => {
    givenUser(changedBeforeLink(), false);

    const result = await useCase.execute('token', 'NouveauMotDePasse1!');

    expect(result.ok).toBe(true);
    expect(hasher.verify).not.toHaveBeenCalled();
  });

  it('refuse un lien déjà utilisé (mot de passe changé depuis son émission)', async () => {
    givenUser(new Date((iat + 60) * 1000));

    const result = await useCase.execute('token', 'NouveauMotDePasse1!');

    expect(result).toEqual({
      ok: false,
      error: { code: 'INVALID_OR_EXPIRED_TOKEN' },
    });
    expect(users.save).not.toHaveBeenCalled();
    expect(refreshTokens.update).not.toHaveBeenCalled();
  });
});
