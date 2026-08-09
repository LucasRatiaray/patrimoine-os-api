import { IsNull, Repository, UpdateResult } from 'typeorm';
import { RefreshToken } from '../entities/refresh-token.entity';
import { TokenService } from '../services/token.service';
import { LogoutUseCase } from './logout.use-case';

/** Les critères TypeORM portent des FindOperator (IsNull), pas des valeurs. */
type Criteria = Record<string, unknown>;

describe('LogoutUseCase', () => {
  let refreshTokens: {
    update: jest.Mock<Promise<UpdateResult>, [Criteria, Criteria]>;
  };
  let tokens: { hash: jest.Mock<string, [string]> };
  let useCase: LogoutUseCase;

  beforeEach(() => {
    refreshTokens = {
      update: jest
        .fn<Promise<UpdateResult>, [Criteria, Criteria]>()
        .mockResolvedValue({ affected: 1 } as UpdateResult),
    };

    tokens = {
      hash: jest.fn<string, [string]>().mockReturnValue('hash-du-token'),
    };

    useCase = new LogoutUseCase(
      refreshTokens as unknown as Repository<RefreshToken>,
      tokens as unknown as TokenService,
    );
  });

  it('révoque le seul token présenté, pas les autres sessions', async () => {
    await useCase.execute('refresh-brut');

    // Se déconnecter d'un appareil ne déconnecte pas les autres :
    // « fermer toutes les sessions » est une fonctionnalité distincte.
    expect(refreshTokens.update).toHaveBeenCalledWith(
      { tokenHash: 'hash-du-token', revokedAt: IsNull() },
      { revokedAt: expect.any(Date) as Date },
    );
  });

  it('cherche le token par son empreinte, jamais par sa valeur en clair', async () => {
    await useCase.execute('refresh-brut');

    expect(tokens.hash).toHaveBeenCalledWith('refresh-brut');
  });

  it('reste silencieux sur un token inconnu ou déjà révoqué', async () => {
    refreshTokens.update.mockResolvedValue({ affected: 0 } as UpdateResult);

    await expect(useCase.execute('refresh-inconnu')).resolves.toBeUndefined();
  });
});
