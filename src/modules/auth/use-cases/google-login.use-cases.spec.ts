import { JwtService } from '@nestjs/jwt';
import { QueryFailedError, type Repository } from 'typeorm';
import { err, ok } from '../../../shared/result';
import { User, UserRole, UserStatus } from '../../users/entities/user.entity';
import type { RefreshToken } from '../entities/refresh-token.entity';
import type { PasswordHasherService } from '../services/password-hasher.service';
import type { TokenService } from '../services/token.service';
import type { TwoFactorAttemptsService } from '../services/two-factor-attempts.service';
import {
  CompleteGoogleLoginUseCase,
  GoogleSignInUseCase,
} from './google-login.use-cases';

const identity = {
  sub: 'google-1',
  email: 'ada@example.com',
  emailVerified: true,
  givenName: 'Ada',
  familyName: 'Lovelace',
};
const account = (fields: Partial<User> = {}): User =>
  Object.assign(new User(), {
    id: 'user-1',
    email: 'ada@example.com',
    role: UserRole.Owner,
    status: UserStatus.Active,
    googleId: null,
    emailVerifiedAt: new Date(),
    deletedAt: null,
    twoFactorEnabled: false,
    ...fields,
  });
const jwt = new JwtService({ secret: 'secret-de-test' });

describe('GoogleSignInUseCase', () => {
  function setup({
    byGoogleId = null,
    byEmail = null,
    saveError,
  }: {
    byGoogleId?: User | null;
    byEmail?: User | null;
    saveError?: Error;
  } = {}) {
    const users = {
      findOne: jest.fn(({ where }: { where: { googleId?: string } }) =>
        Promise.resolve(where.googleId ? byGoogleId : byEmail),
      ),
      create: jest.fn((fields: Partial<User>) => fields),
      save: jest.fn((fields: Partial<User>) =>
        saveError
          ? Promise.reject(saveError)
          : Promise.resolve({ ...fields, id: 'user-new' }),
      ),
      update: jest.fn().mockResolvedValue(undefined),
    };
    const refreshTokens = { update: jest.fn().mockResolvedValue(undefined) };
    const useCase = new GoogleSignInUseCase(
      users as unknown as Repository<User>,
      refreshTokens as unknown as Repository<RefreshToken>,
      {
        hash: jest.fn().mockResolvedValue('empreinte'),
      } as unknown as PasswordHasherService,
      jwt,
    );
    return { useCase, users, refreshTokens };
  }

  it('crée le compte avec le rôle choisi à l’inscription', async () => {
    const { useCase, users } = setup();
    const result = await useCase.execute(identity, UserRole.Tenant);

    expect(result).toMatchObject({ ok: true, value: { created: true } });
    expect(users.create).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'ada@example.com',
        role: UserRole.Tenant,
        googleId: 'google-1',
        passwordSet: false,
        passwordHash: 'empreinte',
      }),
    );
    if (result.ok) {
      expect(jwt.verify(result.value.ticket)).toMatchObject({
        sub: 'user-new',
        purpose: 'google_login',
      });
    }
  });

  it('ne crée pas de compte depuis la page de connexion', async () => {
    const { useCase, users } = setup();
    expect(await useCase.execute(identity, null)).toEqual(
      err({ code: 'ACCOUNT_NOT_FOUND' }),
    );
    expect(users.save).not.toHaveBeenCalled();
  });

  it('refuse une adresse que Google n’a pas vérifiée', async () => {
    const { useCase, users } = setup({ byEmail: account() });
    expect(
      await useCase.execute({ ...identity, emailVerified: false }, null),
    ).toEqual(err({ code: 'EMAIL_NOT_VERIFIED' }));
    expect(users.findOne).not.toHaveBeenCalled();
  });

  it('relie un compte existant sans toucher à son mot de passe', async () => {
    const { useCase, users, refreshTokens } = setup({ byEmail: account() });
    expect(await useCase.execute(identity, null)).toMatchObject({
      ok: true,
      value: { created: false },
    });
    expect(users.update).toHaveBeenCalledWith('user-1', {
      googleId: 'google-1',
    });
    expect(refreshTokens.update).not.toHaveBeenCalled();
  });

  it('ne modifie rien pour un compte déjà relié', async () => {
    const { useCase, users } = setup({
      byGoogleId: account({ googleId: 'google-1' }),
    });
    expect(await useCase.execute(identity, null)).toMatchObject({ ok: true });
    expect(users.update).not.toHaveBeenCalled();
  });

  it('invalide mot de passe et sessions d’un compte jamais vérifié', async () => {
    const { useCase, users, refreshTokens } = setup({
      byEmail: account({ emailVerifiedAt: null }),
    });
    await useCase.execute(identity, null);
    expect(users.update).toHaveBeenCalledWith(
      'user-1',
      expect.objectContaining({
        googleId: 'google-1',
        passwordHash: 'empreinte',
        passwordSet: false,
      }),
    );
    expect(refreshTokens.update).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'user-1' }),
      { revokedAt: expect.any(Date) as Date },
    );
  });

  it.each([
    [
      'compte suspendu',
      account({ status: UserStatus.Suspended }),
      'ACCOUNT_NOT_ACTIVE',
    ],
    [
      'compte relié à un autre compte Google',
      account({ googleId: 'google-2' }),
      'ACCOUNT_UNAVAILABLE',
    ],
  ])('refuse : %s', async (_label, byEmail, code) => {
    const { useCase, users } = setup({ byEmail });
    expect(await useCase.execute(identity, null)).toEqual(err({ code }));
    expect(users.update).not.toHaveBeenCalled();
  });

  it('refuse une adresse encore prise par un compte supprimé', async () => {
    const duplicate = new QueryFailedError('INSERT', [], {
      code: '23505',
    } as unknown as Error);
    expect(
      await setup({ saveError: duplicate }).useCase.execute(
        identity,
        UserRole.Owner,
      ),
    ).toEqual(err({ code: 'ACCOUNT_UNAVAILABLE' }));
    await expect(
      setup({ saveError: new Error('base coupée') }).useCase.execute(
        identity,
        UserRole.Owner,
      ),
    ).rejects.toThrow('base coupée');
  });
});

describe('CompleteGoogleLoginUseCase', () => {
  const ticket = (claims: object = {}, expiresIn = 120) =>
    jwt.sign(
      { sub: 'user-1', purpose: 'google_login', jti: 'jti-1', ...claims },
      { expiresIn },
    );

  function setup(
    user: User | null = account(),
    checked: unknown = ok(undefined),
  ) {
    const query = {
      addSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      getOne: jest.fn().mockResolvedValue(user),
    };
    const tokens = { accessToken: 'acces', refreshToken: 'refresh' };
    const issuePair = jest.fn().mockResolvedValue(tokens);
    const verify = jest.fn().mockResolvedValue(checked);
    const update = jest.fn().mockResolvedValue(undefined);
    const useCase = new CompleteGoogleLoginUseCase(
      {
        createQueryBuilder: () => query,
        update,
      } as unknown as Repository<User>,
      jwt,
      { issuePair } as unknown as TokenService,
      { verify } as unknown as TwoFactorAttemptsService,
    );
    return { useCase, issuePair, verify, tokens, update };
  }

  it('ouvre la session une seule fois par ticket', async () => {
    const { useCase, issuePair, tokens } = setup();
    const value = ticket();
    expect(await useCase.execute(value, undefined, 'Jest')).toMatchObject({
      ok: true,
      value: { tokens },
    });
    expect(await useCase.execute(value, undefined, 'Jest')).toEqual(
      err({ code: 'INVALID_TICKET' }),
    );
    expect(issuePair).toHaveBeenCalledTimes(1);
  });

  it('oublie les tickets expirés sans rouvrir la porte', async () => {
    const { useCase } = setup();
    const value = ticket();
    await useCase.execute(value, undefined, null);

    jest.useFakeTimers({ now: Date.now() + 10 * 60 * 1000 });
    try {
      // Le ticket n'est plus retenu, mais sa signature est périmée.
      expect(await useCase.execute(value, undefined, null)).toEqual(
        err({ code: 'INVALID_TICKET' }),
      );
      await useCase.execute(ticket({ jti: 'jti-2' }), undefined, null);
      expect([...useCase['usedTickets'].keys()]).toEqual(['jti-2']);
    } finally {
      jest.useRealTimers();
    }
  });

  it.each([
    ['illisible', 'abc'],
    ['expiré', ticket({}, -10)],
    ['prévu pour un autre usage', ticket({ purpose: 'magic_link' })],
  ])('refuse un ticket %s', async (_label, value) => {
    const { useCase, issuePair } = setup();
    expect(await useCase.execute(value, undefined, null)).toEqual(
      err({ code: 'INVALID_TICKET' }),
    );
    expect(issuePair).not.toHaveBeenCalled();
  });

  it.each([
    ['supprimé', null, 'INVALID_TICKET'],
    [
      'suspendu',
      account({ status: UserStatus.Suspended }),
      'ACCOUNT_NOT_ACTIVE',
    ],
  ])('refuse un compte %s', async (_label, user, code) => {
    expect(
      await setup(user).useCase.execute(ticket(), undefined, null),
    ).toEqual(err({ code }));
  });

  it('demande le code 2FA et laisse réessayer avec le même ticket', async () => {
    const protectedAccount = account({ twoFactorEnabled: true });
    const { useCase, verify, issuePair } = setup(protectedAccount);
    const value = ticket();

    expect(await useCase.execute(value, undefined, null)).toEqual(
      err({ code: 'TWO_FACTOR_REQUIRED' }),
    );
    verify.mockResolvedValueOnce(err({ code: 'INVALID_TWO_FACTOR_CODE' }));
    expect(await useCase.execute(value, '000000', null)).toEqual(
      err({ code: 'INVALID_TWO_FACTOR_CODE' }),
    );
    expect(issuePair).not.toHaveBeenCalled();

    expect(await useCase.execute(value, '123456', null)).toMatchObject({
      ok: true,
    });
  });
});
