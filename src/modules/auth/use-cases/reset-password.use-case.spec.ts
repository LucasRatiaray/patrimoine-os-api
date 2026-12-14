import type { Repository } from 'typeorm';
import type { User } from '../../users/entities/user.entity';
import type { RefreshToken } from '../entities/refresh-token.entity';
import type { PasswordHasherService } from '../services/password-hasher.service';
import type { TokenService } from '../services/token.service';
import { ResetPasswordUseCase } from './reset-password.use-case';

describe('ResetPasswordUseCase', () => {
  const iat = Math.floor(Date.now() / 1000);
  let users: { findOne: jest.Mock; save: jest.Mock };
  let refreshTokens: { update: jest.Mock };
  let useCase: ResetPasswordUseCase;

  const userChangedAt = (date: Date) => ({
    id: 'user-1',
    lastPasswordChangeAt: date,
  });

  beforeEach(() => {
    users = { findOne: jest.fn(), save: jest.fn() };
    refreshTokens = { update: jest.fn().mockResolvedValue({ affected: 2 }) };
    useCase = new ResetPasswordUseCase(
      users as unknown as Repository<User>,
      refreshTokens as unknown as Repository<RefreshToken>,
      {
        hash: jest.fn().mockResolvedValue('new-hash'),
      } as unknown as PasswordHasherService,
      {
        verifyPasswordResetToken: jest
          .fn()
          .mockResolvedValue({ sub: 'user-1', email: 'a@b.fr', iat }),
      } as unknown as TokenService,
    );
  });

  it('change le mot de passe et révoque toutes les sessions', async () => {
    users.findOne.mockResolvedValue(userChangedAt(new Date((iat - 60) * 1000)));

    const result = await useCase.execute('token', 'NouveauMotDePasse1!');

    expect(result.ok).toBe(true);
    expect(users.save).toHaveBeenCalled();
    const [criteria, changes] = refreshTokens.update.mock.calls[0] as [
      { userId: string },
      { revokedAt: Date },
    ];
    expect(criteria.userId).toBe('user-1');
    expect(changes.revokedAt).toBeInstanceOf(Date);
  });

  it('refuse un lien déjà utilisé (mot de passe changé depuis son émission)', async () => {
    users.findOne.mockResolvedValue(userChangedAt(new Date((iat + 60) * 1000)));

    const result = await useCase.execute('token', 'NouveauMotDePasse1!');

    expect(result).toEqual({
      ok: false,
      error: { code: 'INVALID_OR_EXPIRED_TOKEN' },
    });
    expect(users.save).not.toHaveBeenCalled();
    expect(refreshTokens.update).not.toHaveBeenCalled();
  });
});
