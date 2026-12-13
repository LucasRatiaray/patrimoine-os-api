import type { DataSource } from 'typeorm';
import { RefreshToken } from '../../auth/entities/refresh-token.entity';
import { User, UserRole, UserStatus } from '../../users/entities/user.entity';
import { AdminUserActionsUseCase } from './admin-users.use-cases';

function makeUser(overrides: Partial<User>): User {
  return Object.assign(new User(), {
    id: 'u1',
    email: 'lea@example.test',
    firstName: 'Léa',
    lastName: 'Martin',
    role: UserRole.Owner,
    status: UserStatus.Active,
    emailVerifiedAt: new Date(),
    googleId: null,
    twoFactorEnabled: false,
    failedLoginCount: 0,
    lockedUntil: null,
    lastLoginAt: null,
    createdAt: new Date('2026-11-01'),
    ...overrides,
  });
}

function setup(user: User | null) {
  const repository = {
    findOne: jest.fn().mockResolvedValue(user),
    save: jest.fn().mockImplementation((u: User) => Promise.resolve(u)),
  };
  const manager = {
    getRepository: jest.fn().mockReturnValue(repository),
    save: jest.fn().mockImplementation((u: User) => Promise.resolve(u)),
    update: jest.fn().mockResolvedValue({ affected: 2 }),
  };
  const dataSource = {
    transaction: jest.fn((run: (m: typeof manager) => Promise<unknown>) =>
      run(manager),
    ),
    getRepository: jest.fn().mockReturnValue(repository),
  } as unknown as DataSource;
  return {
    useCase: new AdminUserActionsUseCase(dataSource),
    manager,
    repository,
  };
}

describe('AdminUserActionsUseCase', () => {
  it('suspend un compte et révoque ses sessions', async () => {
    const { useCase, manager } = setup(makeUser({}));

    const result = await useCase.setStatus('admin', 'u1', UserStatus.Suspended);

    expect(result.ok && result.value.status).toBe(UserStatus.Suspended);
    const [entity, criteria, changes] = manager.update.mock.calls[0] as [
      unknown,
      { userId: string },
      { revokedAt: unknown },
    ];
    expect(entity).toBe(RefreshToken);
    expect(criteria.userId).toBe('u1');
    expect(changes.revokedAt).toBeInstanceOf(Date);
  });

  it('réactive un compte sans toucher aux sessions', async () => {
    const { useCase, manager } = setup(
      makeUser({ status: UserStatus.Suspended }),
    );

    const result = await useCase.setStatus('admin', 'u1', UserStatus.Active);

    expect(result.ok && result.value.status).toBe(UserStatus.Active);
    expect(manager.update).not.toHaveBeenCalled();
  });

  it('refuse d’agir sur son propre compte', async () => {
    const { useCase } = setup(makeUser({ id: 'admin' }));

    const result = await useCase.setStatus(
      'admin',
      'admin',
      UserStatus.Suspended,
    );

    expect(result).toEqual({
      ok: false,
      error: { code: 'CANNOT_CHANGE_SELF' },
    });
  });

  it('refuse d’agir sur un autre administrateur', async () => {
    const { useCase } = setup(makeUser({ role: UserRole.Admin }));

    const result = await useCase.unlock('admin', 'u1');

    expect(result).toEqual({
      ok: false,
      error: { code: 'CANNOT_CHANGE_ADMIN' },
    });
  });

  it('signale un compte introuvable', async () => {
    const { useCase } = setup(null);

    const result = await useCase.setStatus('admin', 'u1', UserStatus.Active);

    expect(result).toEqual({ ok: false, error: { code: 'USER_NOT_FOUND' } });
  });

  it('déverrouille un compte et remet le compteur d’échecs à zéro', async () => {
    const { useCase, repository } = setup(
      makeUser({
        failedLoginCount: 5,
        lockedUntil: new Date(Date.now() + 60_000),
      }),
    );

    const result = await useCase.unlock('admin', 'u1');

    expect(result.ok && result.value.lockedUntil).toBeNull();
    expect(repository.save).toHaveBeenCalledWith(
      expect.objectContaining({ failedLoginCount: 0, lockedUntil: null }),
    );
  });
});
