import { authenticator } from 'otplib';
import type { Repository } from 'typeorm';
import { err, ok } from '../../../shared/result';
import type { User } from '../../users/entities/user.entity';
import type { TwoFactorAttemptsService } from '../services/two-factor-attempts.service';
import { TwoFactorService } from '../services/two-factor.service';
import {
  DisableTwoFactorUseCase,
  EnableTwoFactorUseCase,
  SetupTwoFactorUseCase,
} from './two-factor.use-cases';

function repository(user: Partial<User> | null) {
  const query = {
    addSelect: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    getOne: jest.fn().mockResolvedValue(user),
  };
  const users = {
    findOne: jest.fn().mockResolvedValue(user),
    createQueryBuilder: () => query,
    update: jest.fn().mockResolvedValue(undefined),
  };
  return { users, typed: users as unknown as Repository<User> };
}

describe('activation de la double authentification', () => {
  const twoFactor = new TwoFactorService();

  it('génère un secret et un QR code, sans activer la 2FA', async () => {
    const { users, typed } = repository({
      id: 'user-1',
      email: 'ada@example.com',
    });
    const result = await new SetupTwoFactorUseCase(typed, twoFactor).execute(
      'user-1',
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.otpauthUrl).toMatch(/^otpauth:\/\/totp\/PatrimoineOS/);
    expect(result.value.qrCodeDataUrl).toMatch(/^data:image\/png;base64,/);
    expect(users.update).toHaveBeenCalledWith('user-1', {
      twoFactorSecret: result.value.secret,
    });
  });

  it('active la 2FA avec un vrai code de l’application', async () => {
    const secret = authenticator.generateSecret();
    const { users, typed } = repository({
      id: 'user-1',
      twoFactorSecret: secret,
    });
    expect(
      await new EnableTwoFactorUseCase(typed, twoFactor).execute(
        'user-1',
        ` ${authenticator.generate(secret)} `,
      ),
    ).toEqual(ok(undefined));
    expect(users.update).toHaveBeenCalledWith('user-1', {
      twoFactorEnabled: true,
    });
  });

  it.each([
    ['compte introuvable', null, 'USER_NOT_FOUND'],
    ['secret jamais demandé', { twoFactorSecret: null }, 'NO_SECRET'],
    [
      'code faux',
      { twoFactorSecret: authenticator.generateSecret() },
      'INVALID_CODE',
    ],
  ])('n’active rien : %s', async (_label, user, error) => {
    const { users, typed } = repository(user);
    expect(
      await new EnableTwoFactorUseCase(typed, twoFactor).execute(
        'user-1',
        'abcdef',
      ),
    ).toEqual(err(error));
    expect(users.update).not.toHaveBeenCalled();
  });

  it('ne génère pas de secret pour un compte introuvable', async () => {
    const { typed } = repository(null);
    expect(
      await new SetupTwoFactorUseCase(typed, twoFactor).execute('user-9'),
    ).toEqual(err('USER_NOT_FOUND'));
  });
});

describe('DisableTwoFactorUseCase', () => {
  const enabled = {
    id: 'user-1',
    twoFactorEnabled: true,
    twoFactorSecret: 'S',
  };
  const run = (user: Partial<User> | null, checked: unknown) => {
    const { users, typed } = repository(user);
    const verify = jest.fn().mockResolvedValue(checked);
    return {
      users,
      verify,
      result: new DisableTwoFactorUseCase(typed, {
        verify,
      } as unknown as TwoFactorAttemptsService).execute('user-1', '123456'),
    };
  };

  it('désactive la 2FA et efface le secret après un code juste', async () => {
    const { users, result } = run(enabled, ok(undefined));
    expect(await result).toEqual(ok(undefined));
    expect(users.update).toHaveBeenCalledWith('user-1', {
      twoFactorEnabled: false,
      twoFactorSecret: null,
    });
  });

  const until = new Date('2026-12-15T10:00:00Z');
  it.each([
    [
      'code faux',
      { code: 'INVALID_TWO_FACTOR_CODE' },
      { code: 'INVALID_CODE' },
    ],
    [
      'trop d’essais',
      { code: 'TWO_FACTOR_LOCKED', until },
      { code: 'TWO_FACTOR_LOCKED', until },
    ],
  ])('garde la 2FA active : %s', async (_label, checked, expected) => {
    const { users, result } = run(enabled, err(checked));
    expect(await result).toEqual(err(expected));
    expect(users.update).not.toHaveBeenCalled();
  });

  it.each([
    ['compte introuvable', null, 'USER_NOT_FOUND'],
    ['2FA inactive', { twoFactorEnabled: false }, 'NOT_ENABLED'],
  ])('ne vérifie aucun code : %s', async (_label, user, code) => {
    const { verify, result } = run(user, ok(undefined));
    expect(await result).toEqual(err({ code }));
    expect(verify).not.toHaveBeenCalled();
  });
});
