import { IsNull, Repository, UpdateResult } from 'typeorm';
import { User, UserRole, UserStatus } from '../../users/entities/user.entity';
import { RefreshToken } from '../entities/refresh-token.entity';
import { TokenService, type TokenPair } from '../services/token.service';
import { RefreshUseCase } from './refresh.use-case';

/** Les critères TypeORM portent des FindOperator (IsNull), pas des valeurs. */
type Criteria = Record<string, unknown>;

type RefreshTokensRepositoryMock = {
  findOne: jest.Mock<Promise<RefreshToken | null>, [unknown]>;
  update: jest.Mock<Promise<UpdateResult>, [Criteria, Criteria]>;
};

type UsersRepositoryMock = {
  findOne: jest.Mock<Promise<User | null>, [unknown]>;
};

type TokenServiceMock = {
  hash: jest.Mock<string, [string]>;
  issuePair: jest.Mock<Promise<TokenPair>, [User, string | null, Date]>;
};

const PRESENTED = 'refresh-brut';
const PRESENTED_HASH = 'hash-du-token';

function makeToken(overrides: Partial<RefreshToken> = {}): RefreshToken {
  const defaults: Partial<RefreshToken> = {
    id: 'token-1',
    userId: 'user-1',
    tokenHash: PRESENTED_HASH,
    usedAt: null,
    revokedAt: null,
    userAgent: null,
    expiresAt: new Date(Date.now() + 86_400_000),
  };

  return Object.assign(new RefreshToken(), defaults, overrides);
}

function makeUser(overrides: Partial<User> = {}): User {
  const defaults: Partial<User> = {
    id: 'user-1',
    role: UserRole.Owner,
    status: UserStatus.Active,
    deletedAt: null,
  };

  return Object.assign(new User(), defaults, overrides);
}

describe('RefreshUseCase', () => {
  let refreshTokens: RefreshTokensRepositoryMock;
  let users: UsersRepositoryMock;
  let tokens: TokenServiceMock;
  let useCase: RefreshUseCase;

  function givenStoredToken(token: RefreshToken | null): void {
    refreshTokens.findOne.mockResolvedValue(token);
  }

  /** 1 = la ligne était encore libre, 0 = une autre requête l'a consommée. */
  function givenClaimAffects(rows: number): void {
    refreshTokens.update.mockResolvedValue({ affected: rows } as UpdateResult);
  }

  beforeEach(() => {
    refreshTokens = {
      findOne: jest
        .fn<Promise<RefreshToken | null>, [unknown]>()
        .mockResolvedValue(null),
      update: jest
        .fn<Promise<UpdateResult>, [Criteria, Criteria]>()
        .mockResolvedValue({ affected: 1 } as UpdateResult),
    };

    users = {
      findOne: jest
        .fn<Promise<User | null>, [unknown]>()
        .mockResolvedValue(makeUser()),
    };

    tokens = {
      hash: jest.fn<string, [string]>().mockReturnValue(PRESENTED_HASH),
      issuePair: jest
        .fn<Promise<TokenPair>, [User, string | null, Date]>()
        .mockResolvedValue({
          accessToken: 'nouvel-acces',
          refreshToken: 'nouveau-refresh',
        }),
    };

    useCase = new RefreshUseCase(
      refreshTokens as unknown as Repository<RefreshToken>,
      users as unknown as Repository<User>,
      tokens as unknown as TokenService,
    );
  });

  it('émet une nouvelle paire et consomme le token présenté', async () => {
    givenStoredToken(makeToken());

    const result = await useCase.execute(PRESENTED, 'Firefox/142.0');

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.refreshToken).toBe('nouveau-refresh');
    }
    // Sans la clause usedAt: IsNull(), deux requêtes simultanées
    // consommeraient la même ligne toutes les deux.
    expect(refreshTokens.update).toHaveBeenCalledWith(
      { id: 'token-1', usedAt: IsNull() },
      { usedAt: expect.any(Date) as Date },
    );
  });

  it('cherche le token par son empreinte, jamais par sa valeur en clair', async () => {
    givenStoredToken(makeToken());

    await useCase.execute(PRESENTED, null);

    expect(tokens.hash).toHaveBeenCalledWith(PRESENTED);
    expect(refreshTokens.findOne).toHaveBeenCalledWith({
      where: { tokenHash: PRESENTED_HASH },
    });
  });

  it('refuse un token inconnu sans rien révoquer', async () => {
    givenStoredToken(null);

    const result = await useCase.execute(PRESENTED, null);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('INVALID_REFRESH_TOKEN');
    }
    expect(refreshTokens.update).not.toHaveBeenCalled();
  });

  it('refuse un token révoqué sans relancer une révocation de masse', async () => {
    givenStoredToken(makeToken({ revokedAt: new Date() }));

    const result = await useCase.execute(PRESENTED, null);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('INVALID_REFRESH_TOKEN');
    }
    expect(refreshTokens.update).not.toHaveBeenCalled();
  });

  it('refuse un token expiré', async () => {
    givenStoredToken(makeToken({ expiresAt: new Date(Date.now() - 1_000) }));

    const result = await useCase.execute(PRESENTED, null);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('INVALID_REFRESH_TOKEN');
    }
    expect(tokens.issuePair).not.toHaveBeenCalled();
  });

  it('révoque toutes les sessions quand un token déjà consommé revient', async () => {
    givenStoredToken(makeToken({ usedAt: new Date() }));

    const result = await useCase.execute(PRESENTED, null);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('TOKEN_REUSED');
    }
    // Deux copies du token existent et on ignore laquelle se présente :
    // les deux appareils tombent.
    expect(refreshTokens.update).toHaveBeenCalledWith(
      { userId: 'user-1', revokedAt: IsNull() },
      { revokedAt: expect.any(Date) as Date },
    );
  });

  it('traite une course perdue sur le claim comme un rejeu', async () => {
    givenStoredToken(makeToken());
    givenClaimAffects(0);

    const result = await useCase.execute(PRESENTED, null);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('TOKEN_REUSED');
    }
    expect(refreshTokens.update).toHaveBeenLastCalledWith(
      { userId: 'user-1', revokedAt: IsNull() },
      { revokedAt: expect.any(Date) as Date },
    );
    expect(tokens.issuePair).not.toHaveBeenCalled();
  });

  it('refuse un compte suspendu', async () => {
    givenStoredToken(makeToken());
    users.findOne.mockResolvedValue(makeUser({ status: UserStatus.Suspended }));

    const result = await useCase.execute(PRESENTED, null);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('ACCOUNT_NOT_ACTIVE');
    }
    expect(tokens.issuePair).not.toHaveBeenCalled();
  });

  it('refuse un utilisateur disparu', async () => {
    givenStoredToken(makeToken());
    users.findOne.mockResolvedValue(null);

    const result = await useCase.execute(PRESENTED, null);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('ACCOUNT_NOT_ACTIVE');
    }
  });

  it('ne consomme pas le token quand le compte n’est pas actif', async () => {
    givenStoredToken(makeToken());
    users.findOne.mockResolvedValue(makeUser({ status: UserStatus.Suspended }));

    await useCase.execute(PRESENTED, null);

    // Une ligne « consommée mais non révoquée » ferait diagnostiquer le
    // prochain rejeu comme un vol, alors que le motif était la suspension.
    expect(refreshTokens.update).not.toHaveBeenCalled();
  });
});
