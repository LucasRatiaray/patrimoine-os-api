import { Repository } from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { TokenService } from '../services/token.service';
import { TwoFactorAttemptsService } from '../services/two-factor-attempts.service';
import { VerifyMagicLinkUseCase } from './verify-magic-link.use-case';

describe('VerifyMagicLinkUseCase', () => {
  let useCase: VerifyMagicLinkUseCase;
  let users: { createQueryBuilder: jest.Mock; update: jest.Mock };
  let tokenService: { verifyMagicLinkToken: jest.Mock; issuePair: jest.Mock };
  let twoFactorAttempts: { verify: jest.Mock };

  beforeEach(() => {
    users = {
      createQueryBuilder: jest.fn(),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
    };
    tokenService = {
      verifyMagicLinkToken: jest.fn().mockResolvedValue({
        sub: 'user-1',
        email: 'ada@example.com',
        iat: Math.floor(Date.now() / 1000),
      }),
      issuePair: jest.fn().mockResolvedValue({
        accessToken: 'acc-token',
        refreshToken: 'ref-token',
      }),
    };
    twoFactorAttempts = {
      verify: jest.fn().mockResolvedValue({ ok: true, value: undefined }),
    };

    useCase = new VerifyMagicLinkUseCase(
      users as unknown as Repository<User>,
      tokenService as unknown as TokenService,
      twoFactorAttempts as unknown as TwoFactorAttemptsService,
    );
  });

  it('connecte l’utilisateur si le token magique est valide', async () => {
    const mockUser = {
      id: 'user-1',
      email: 'ada@example.com',
      twoFactorEnabled: false,
      isActive: () => true,
      emailVerifiedAt: null,
    };
    const qb = {
      addSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      getOne: jest.fn().mockResolvedValue(mockUser),
    };
    users.createQueryBuilder.mockReturnValue(qb);

    const result = await useCase.execute(
      'valid-magic-token',
      undefined,
      'Jest',
    );

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.tokens.accessToken).toBe('acc-token');
      expect(users.update).toHaveBeenCalled();
      expect(tokenService.issuePair).toHaveBeenCalled();
    }
  });

  it('exige un code 2FA si le compte a activé la double authentification', async () => {
    const mockUser = {
      id: 'user-1',
      email: 'ada@example.com',
      twoFactorEnabled: true,
      twoFactorSecret: 'secret-base32',
      isActive: () => true,
    };
    const qb = {
      addSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      getOne: jest.fn().mockResolvedValue(mockUser),
    };
    users.createQueryBuilder.mockReturnValue(qb);

    const result = await useCase.execute(
      'valid-magic-token',
      undefined,
      'Jest',
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('TWO_FACTOR_REQUIRED');
    }
    expect(tokenService.issuePair).not.toHaveBeenCalled();
  });

  it('refuse la connexion si le token magique a expiré ou est invalide', async () => {
    tokenService.verifyMagicLinkToken.mockRejectedValue(
      new Error('jwt expired'),
    );

    const result = await useCase.execute('expired-token');

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('INVALID_OR_EXPIRED_TOKEN');
    }
    expect(tokenService.issuePair).not.toHaveBeenCalled();
  });

  it('refuse un lien déjà utilisé (connexion postérieure à son émission)', async () => {
    const qb = {
      addSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      getOne: jest.fn().mockResolvedValue({
        id: 'user-1',
        twoFactorEnabled: false,
        isActive: () => true,
        lastLoginAt: new Date(Date.now() + 60_000),
      }),
    };
    users.createQueryBuilder.mockReturnValue(qb);

    const result = await useCase.execute('valid-magic-token');

    expect(result).toEqual({
      ok: false,
      error: { code: 'INVALID_OR_EXPIRED_TOKEN' },
    });
    expect(tokenService.issuePair).not.toHaveBeenCalled();
  });
});
