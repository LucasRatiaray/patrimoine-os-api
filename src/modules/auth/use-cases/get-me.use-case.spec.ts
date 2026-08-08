import { Repository } from 'typeorm';
import { User, UserRole, UserStatus } from '../../users/entities/user.entity';
import { GetMeUseCase } from './get-me.use-case';

/** Décrit uniquement ce que le use-case consomme de sa dépendance. */
type UsersRepositoryMock = {
  findOne: jest.Mock<Promise<User | null>, [object]>;
};

describe('GetMeUseCase', () => {
  let users: UsersRepositoryMock;
  let useCase: GetMeUseCase;

  beforeEach(() => {
    users = { findOne: jest.fn<Promise<User | null>, [object]>() };
    useCase = new GetMeUseCase(users as unknown as Repository<User>);
  });

  it('renvoie l’utilisateur correspondant à l’identifiant du token', async () => {
    const user = Object.assign(new User(), {
      id: 'user-1',
      email: 'ada@example.com',
      role: UserRole.Owner,
      status: UserStatus.Active,
      deletedAt: null,
    });
    users.findOne.mockResolvedValue(user);

    const result = await useCase.execute('user-1');

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toBe(user);
    }
    // L'identifiant vient du claim `sub`, jamais du corps de la requête.
    // Pas d'addSelect non plus : `select: false` garde le hash hors de la
    // requête, et TypeORM filtre seul les comptes soft-deleted.
    expect(users.findOne).toHaveBeenCalledWith({ where: { id: 'user-1' } });
  });

  it('signale un utilisateur introuvable sans lever d’exception', async () => {
    users.findOne.mockResolvedValue(null);

    const result = await useCase.execute('user-inconnu');

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('USER_NOT_FOUND');
    }
  });
});
