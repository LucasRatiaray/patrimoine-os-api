import type { JwtService } from '@nestjs/jwt';
import { Repository } from 'typeorm';
import type { FileStorageService } from '../../../core/storage/file-storage.service';
import type { PersonalDataCollector } from '../../privacy/personal-data.collector';
import { User } from '../../users/entities/user.entity';
import { RefreshToken } from '../entities/refresh-token.entity';
import { AccountEraser } from '../services/account-eraser.service';
import { PasswordHasherService } from '../services/password-hasher.service';
import {
  ConfirmAccountDeletionUseCase,
  DeleteAccountUseCase,
} from './delete-account.use-case';

describe('DeleteAccountUseCase', () => {
  let useCase: DeleteAccountUseCase;
  let users: {
    createQueryBuilder: jest.Mock;
    delete: jest.Mock;
    findOne: jest.Mock;
  };
  let refreshTokens: { delete: jest.Mock };
  let passwordHasher: { verify: jest.Mock };
  let personalData: { storageKeysToErase: jest.Mock };
  let storage: { remove: jest.Mock };
  let eraser: AccountEraser;

  const givenUser = (fields: Partial<User>) => {
    users.createQueryBuilder.mockReturnValue({
      addSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      getOne: jest.fn().mockResolvedValue({
        id: 'user-1',
        passwordHash: 'hashed-secret',
        passwordSet: true,
        ...fields,
      }),
    });
  };

  beforeEach(() => {
    users = {
      createQueryBuilder: jest.fn(),
      delete: jest.fn().mockResolvedValue({ affected: 1 }),
      findOne: jest.fn(),
    };
    refreshTokens = {
      delete: jest.fn().mockResolvedValue({ affected: 2 }),
    };
    passwordHasher = { verify: jest.fn() };
    personalData = {
      storageKeysToErase: jest
        .fn()
        .mockResolvedValue(['applications/a.pdf', 'incidents/b.png']),
    };
    storage = { remove: jest.fn().mockResolvedValue(undefined) };
    eraser = new AccountEraser(
      users as unknown as Repository<User>,
      refreshTokens as unknown as Repository<RefreshToken>,
      personalData as unknown as PersonalDataCollector,
      storage as unknown as FileStorageService,
    );
    useCase = new DeleteAccountUseCase(
      users as unknown as Repository<User>,
      passwordHasher as unknown as PasswordHasherService,
      eraser,
    );
  });

  it('supprime définitivement le compte et ses tokens si le mot de passe est valide', async () => {
    givenUser({});
    passwordHasher.verify.mockResolvedValue(true);

    const result = await useCase.execute('user-1', 'Password!123');

    expect(result.ok).toBe(true);
    expect(passwordHasher.verify).toHaveBeenCalledWith(
      'hashed-secret',
      'Password!123',
    );
    expect(refreshTokens.delete).toHaveBeenCalledWith({ userId: 'user-1' });
    expect(users.delete).toHaveBeenCalledWith('user-1');
    // Les fichiers déposés partent avec le compte (Art. 17).
    expect(personalData.storageKeysToErase).toHaveBeenCalledWith('user-1');
    expect(storage.remove).toHaveBeenCalledWith('applications/a.pdf');
    expect(storage.remove).toHaveBeenCalledWith('incidents/b.png');
  });

  it('refuse la suppression si le mot de passe est erroné', async () => {
    givenUser({});
    passwordHasher.verify.mockResolvedValue(false);

    const result = await useCase.execute('user-1', 'WrongPassword');

    expect(result).toEqual({ ok: false, error: { code: 'INVALID_PASSWORD' } });
    expect(users.delete).not.toHaveBeenCalled();
  });

  it('oriente un compte sans mot de passe vers la confirmation par e-mail', async () => {
    givenUser({ passwordSet: false });

    const result = await useCase.execute('user-1', 'anything');

    expect(result).toEqual({ ok: false, error: { code: 'PASSWORD_NOT_SET' } });
    expect(passwordHasher.verify).not.toHaveBeenCalled();
    expect(users.delete).not.toHaveBeenCalled();
  });

  describe('confirmation par lien e-mail', () => {
    let jwt: { verifyAsync: jest.Mock };
    let confirm: ConfirmAccountDeletionUseCase;

    beforeEach(() => {
      jwt = { verifyAsync: jest.fn() };
      confirm = new ConfirmAccountDeletionUseCase(
        users as unknown as Repository<User>,
        jwt as unknown as JwtService,
        eraser,
      );
    });

    it('efface le compte avec un lien valide', async () => {
      jwt.verifyAsync.mockResolvedValue({
        sub: 'user-1',
        email: 'lea@example.com',
        purpose: 'account_deletion',
      });
      users.findOne.mockResolvedValue({
        id: 'user-1',
        email: 'lea@example.com',
      });

      expect((await confirm.execute('token')).ok).toBe(true);
      expect(users.delete).toHaveBeenCalledWith('user-1');
      expect(storage.remove).toHaveBeenCalledTimes(2);
    });

    it.each([
      [
        'expiré ou falsifié',
        () => jwt.verifyAsync.mockRejectedValue(new Error('jwt expired')),
      ],
      [
        'émis pour un autre usage (lien magique)',
        () =>
          jwt.verifyAsync.mockResolvedValue({
            sub: 'user-1',
            email: 'lea@example.com',
            purpose: 'magic_link',
          }),
      ],
      [
        'pour une adresse changée depuis',
        () => {
          jwt.verifyAsync.mockResolvedValue({
            sub: 'user-1',
            email: 'old@example.com',
            purpose: 'account_deletion',
          });
          users.findOne.mockResolvedValue({
            id: 'user-1',
            email: 'new@example.com',
          });
        },
      ],
      [
        'déjà utilisé (compte disparu)',
        () => {
          jwt.verifyAsync.mockResolvedValue({
            sub: 'user-1',
            email: 'lea@example.com',
            purpose: 'account_deletion',
          });
          users.findOne.mockResolvedValue(null);
        },
      ],
    ])('refuse un lien %s', async (_label, arrange) => {
      arrange();

      const result = await confirm.execute('token');

      expect(result).toEqual({
        ok: false,
        error: { code: 'INVALID_OR_EXPIRED_TOKEN' },
      });
      expect(users.delete).not.toHaveBeenCalled();
    });
  });
});
