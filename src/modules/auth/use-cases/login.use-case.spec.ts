import { Repository, UpdateResult } from 'typeorm';
import { User, UserRole, UserStatus } from '../../users/entities/user.entity';
import { LoginDto } from '../dto/login.dto';
import { PasswordHasherService } from '../services/password-hasher.service';
import { TokenService, type TokenPair } from '../services/token.service';
import { TwoFactorAttemptsService } from '../services/two-factor-attempts.service';
import { LoginUseCase } from './login.use-case';

/** Décrit uniquement ce que le use-case consomme de ses dépendances. */
type QueryBuilderMock = {
  addSelect: jest.Mock<QueryBuilderMock, [string]>;
  where: jest.Mock<QueryBuilderMock, [string, Record<string, unknown>]>;
  getOne: jest.Mock<Promise<User | null>, []>;
};

type UsersRepositoryMock = {
  createQueryBuilder: jest.Mock<QueryBuilderMock, [string]>;
  update: jest.Mock<Promise<UpdateResult>, [string, Partial<User>]>;
};

type PasswordHasherMock = {
  verify: jest.Mock<Promise<boolean>, [string, string]>;
};

type TokenServiceMock = {
  issuePair: jest.Mock<Promise<TokenPair>, [User, string | null, Date]>;
};

/**
 * Instance réelle de User : les règles de domaine (isLocked, isActive) sont
 * celles de l'entité, pas des bouchons — c'est leur interaction avec le
 * use-case qu'on teste.
 */
function makeUser(overrides: Partial<User> = {}): User {
  const defaults: Partial<User> = {
    id: 'user-1',
    email: 'ada@example.com',
    passwordHash: 'hash-en-base',
    role: UserRole.Owner,
    status: UserStatus.Active,
    emailVerifiedAt: new Date(),
    lastPasswordChangeAt: new Date(),
    failedLoginCount: 0,
    lockedUntil: null,
    lastLoginAt: null,
    deletedAt: null,
  };

  return Object.assign(new User(), defaults, overrides);
}

describe('LoginUseCase', () => {
  let users: UsersRepositoryMock;
  let queryBuilder: QueryBuilderMock;
  let passwordHasher: PasswordHasherMock;
  let tokens: TokenServiceMock;
  let twoFactorAttempts: { verify: jest.Mock };
  let useCase: LoginUseCase;

  const dto: LoginDto = {
    email: 'ada@example.com',
    password: 'Motdepasse!2026',
  };

  /** Place l'utilisateur que la requête de recherche renverra. */
  function givenUser(user: User | null): void {
    queryBuilder.getOne.mockResolvedValue(user);
  }

  beforeEach(() => {
    queryBuilder = {
      addSelect: jest.fn<QueryBuilderMock, [string]>(() => queryBuilder),
      where: jest.fn<QueryBuilderMock, [string, Record<string, unknown>]>(
        () => queryBuilder,
      ),
      getOne: jest.fn<Promise<User | null>, []>().mockResolvedValue(null),
    };

    users = {
      createQueryBuilder: jest.fn<QueryBuilderMock, [string]>(
        () => queryBuilder,
      ),
      update: jest
        .fn<Promise<UpdateResult>, [string, Partial<User>]>()
        .mockResolvedValue({} as UpdateResult),
    };

    passwordHasher = {
      verify: jest
        .fn<Promise<boolean>, [string, string]>()
        .mockResolvedValue(false),
    };

    tokens = {
      issuePair: jest
        .fn<Promise<TokenPair>, [User, string | null, Date]>()
        .mockResolvedValue({
          accessToken: 'jeton-signé',
          refreshToken: 'refresh-brut',
        }),
    };

    twoFactorAttempts = {
      verify: jest.fn().mockResolvedValue({ ok: true, value: undefined }),
    };

    useCase = new LoginUseCase(
      users as unknown as Repository<User>,
      passwordHasher as unknown as PasswordHasherService,
      tokens as unknown as TokenService,
      twoFactorAttempts as unknown as TwoFactorAttemptsService,
    );
  });

  it('émet un token et remet les compteurs à zéro quand les identifiants sont bons', async () => {
    givenUser(makeUser({ failedLoginCount: 3 }));
    passwordHasher.verify.mockResolvedValue(true);

    const result = await useCase.execute(dto, null);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.accessToken).toBe('jeton-signé');
    }
    expect(users.update).toHaveBeenCalledWith('user-1', {
      failedLoginCount: 0,
      lockedUntil: null,
      lastLoginAt: expect.any(Date) as Date,
    });
  });

  it('délègue l’émission de la paire, en transmettant le user-agent', async () => {
    const user = makeUser();
    givenUser(user);
    passwordHasher.verify.mockResolvedValue(true);

    const result = await useCase.execute(dto, 'Firefox/142.0');

    expect(tokens.issuePair).toHaveBeenCalledWith(
      user,
      'Firefox/142.0',
      expect.any(Date) as Date,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.refreshToken).toBe('refresh-brut');
    }
  });

  it('n’émet aucune paire quand l’authentification échoue', async () => {
    givenUser(makeUser());
    passwordHasher.verify.mockResolvedValue(false);

    await useCase.execute(dto, null);

    expect(tokens.issuePair).not.toHaveBeenCalled();
  });

  it('vérifie quand même un hash sur un email inconnu, pour égaliser le temps de réponse', async () => {
    givenUser(null);

    const result = await useCase.execute(dto, null);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('INVALID_CREDENTIALS');
    }
    // Sans cet appel, la réponse reviendrait en ~2 ms au lieu de ~90 ms et
    // le temps suffirait à énumérer les comptes existants.
    expect(passwordHasher.verify).toHaveBeenCalledWith(
      expect.stringContaining('$argon2id$') as string,
      dto.password,
    );
    expect(users.update).not.toHaveBeenCalled();
  });

  it('incrémente le compteur sans verrouiller tant que le seuil n’est pas atteint', async () => {
    givenUser(makeUser({ failedLoginCount: 1 }));
    passwordHasher.verify.mockResolvedValue(false);

    const result = await useCase.execute(dto, null);

    expect(result.ok).toBe(false);
    expect(users.update).toHaveBeenCalledWith('user-1', {
      failedLoginCount: 2,
      lockedUntil: null,
    });
  });

  it('verrouille le compte à la cinquième tentative infructueuse', async () => {
    givenUser(makeUser({ failedLoginCount: 4 }));
    passwordHasher.verify.mockResolvedValue(false);

    await useCase.execute(dto, null);

    expect(users.update).toHaveBeenCalledWith('user-1', {
      failedLoginCount: 5,
      lockedUntil: expect.any(Date) as Date,
    });
  });

  it('refuse un compte verrouillé sans même vérifier le mot de passe', async () => {
    const lockedUntil = new Date(Date.now() + 60_000);
    givenUser(makeUser({ failedLoginCount: 5, lockedUntil }));

    const result = await useCase.execute(dto, null);

    expect(result.ok).toBe(false);
    if (!result.ok && result.error.code === 'ACCOUNT_LOCKED') {
      expect(result.error.until).toBe(lockedUntil);
    } else {
      throw new Error('ACCOUNT_LOCKED attendu');
    }
    // Un verrou contournable en devinant le bon mot de passe ne protège rien.
    expect(passwordHasher.verify).not.toHaveBeenCalled();
  });

  it('repart d’un compteur neuf quand le verrou a expiré', async () => {
    givenUser(
      makeUser({
        failedLoginCount: 5,
        lockedUntil: new Date(Date.now() - 60_000),
      }),
    );
    passwordHasher.verify.mockResolvedValue(false);

    await useCase.execute(dto, null);

    // 5 échecs oubliés, puis 1 pour la tentative en cours : sans la remise à
    // zéro, une seule faute de frappe reverrouillerait le compte.
    expect(users.update).toHaveBeenCalledWith('user-1', {
      failedLoginCount: 1,
      lockedUntil: null,
    });
  });

  it('ne signale un compte suspendu qu’après avoir validé le mot de passe', async () => {
    givenUser(makeUser({ status: UserStatus.Suspended }));
    passwordHasher.verify.mockResolvedValue(true);

    const result = await useCase.execute(dto, null);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('ACCOUNT_NOT_ACTIVE');
    }
    // Répondre avant la vérification donnerait à un inconnu la liste des
    // comptes existants et de ceux qui sont sanctionnés.
    expect(passwordHasher.verify).toHaveBeenCalledWith(
      'hash-en-base',
      dto.password,
    );
    expect(users.update).not.toHaveBeenCalled();
  });

  it('refuse la connexion si l’adresse email n’a pas été confirmée', async () => {
    givenUser(makeUser({ emailVerifiedAt: null }));
    passwordHasher.verify.mockResolvedValue(true);

    const result = await useCase.execute(dto, null);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('EMAIL_NOT_VERIFIED');
    }
    expect(tokens.issuePair).not.toHaveBeenCalled();
  });

  it('refuse la connexion si le mot de passe a plus de 60 jours (politique CNIL)', async () => {
    const sixtyOneDaysAgo = new Date(Date.now() - 61 * 24 * 60 * 60 * 1000);
    givenUser(makeUser({ lastPasswordChangeAt: sixtyOneDaysAgo }));
    passwordHasher.verify.mockResolvedValue(true);

    const result = await useCase.execute(dto, null);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('PASSWORD_EXPIRED');
    }
    expect(tokens.issuePair).not.toHaveBeenCalled();
  });

  it('exige un code 2FA si la double authentification est activée', async () => {
    givenUser(
      makeUser({
        twoFactorEnabled: true,
        twoFactorSecret: 'secret-base32',
      }),
    );
    passwordHasher.verify.mockResolvedValue(true);

    const result = await useCase.execute(dto, null);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('TWO_FACTOR_REQUIRED');
    }
    expect(tokens.issuePair).not.toHaveBeenCalled();
  });

  it('accepte la connexion si le code 2FA fourni est valide', async () => {
    givenUser(
      makeUser({
        twoFactorEnabled: true,
        twoFactorSecret: 'secret-base32',
      }),
    );
    passwordHasher.verify.mockResolvedValue(true);

    const result = await useCase.execute(
      { ...dto, twoFactorCode: '123456' },
      null,
    );

    expect(result.ok).toBe(true);
    expect(tokens.issuePair).toHaveBeenCalled();
  });

  it('refuse la connexion quand le compteur 2FA du compte est verrouillé', async () => {
    const until = new Date(Date.now() + 10 * 60 * 1000);
    givenUser(
      makeUser({
        twoFactorEnabled: true,
        twoFactorSecret: 'secret-base32',
      }),
    );
    passwordHasher.verify.mockResolvedValue(true);
    twoFactorAttempts.verify.mockResolvedValue({
      ok: false,
      error: { code: 'TWO_FACTOR_LOCKED', until },
    });

    const result = await useCase.execute(
      { ...dto, twoFactorCode: '123456' },
      null,
    );

    expect(result).toEqual({
      ok: false,
      error: { code: 'TWO_FACTOR_LOCKED', until },
    });
    expect(tokens.issuePair).not.toHaveBeenCalled();
    const updates = users.update.mock.calls.map(([, changes]) => changes);
    expect(updates.some((changes) => 'lastLoginAt' in changes)).toBe(false);
  });
});
