import { Repository } from 'typeorm';
import { User } from '../../users/entities/user.entity';
import {
  MAX_TWO_FACTOR_FAILURES,
  TWO_FACTOR_LOCK_MS,
  TwoFactorAttemptsService,
} from './two-factor-attempts.service';
import { TwoFactorService } from './two-factor.service';

describe('TwoFactorAttemptsService', () => {
  const now = new Date('2026-12-14T12:00:00Z');
  const user = { id: 'user-1', twoFactorSecret: 'secret-base32' };

  let updateBuilder: {
    update: jest.Mock;
    set: jest.Mock;
    where: jest.Mock;
    andWhere: jest.Mock;
    setParameters: jest.Mock;
    execute: jest.Mock;
  };
  let users: {
    createQueryBuilder: jest.Mock;
    findOne: jest.Mock;
    update: jest.Mock;
  };
  let totp: { verify: jest.Mock };
  let service: TwoFactorAttemptsService;

  beforeEach(() => {
    updateBuilder = {
      update: jest.fn(() => updateBuilder),
      set: jest.fn(() => updateBuilder),
      where: jest.fn(() => updateBuilder),
      andWhere: jest.fn(() => updateBuilder),
      setParameters: jest.fn(() => updateBuilder),
      execute: jest.fn().mockResolvedValue({ affected: 1 }),
    };
    users = {
      createQueryBuilder: jest.fn(() => updateBuilder),
      findOne: jest.fn(),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
    };
    totp = { verify: jest.fn().mockReturnValue(true) };
    service = new TwoFactorAttemptsService(
      users as unknown as Repository<User>,
      totp as unknown as TwoFactorService,
    );
  });

  it('réserve un essai, puis remet le compteur à zéro quand le code est bon', async () => {
    const result = await service.verify(user, '123456', now);

    expect(result.ok).toBe(true);
    expect(updateBuilder.where).toHaveBeenCalledWith('id = :id', {
      id: 'user-1',
    });
    expect(updateBuilder.setParameters).toHaveBeenCalledWith({
      max: MAX_TWO_FACTOR_FAILURES,
      lockUntil: new Date(now.getTime() + TWO_FACTOR_LOCK_MS),
      now,
    });
    expect(totp.verify).toHaveBeenCalledWith('123456', 'secret-base32');
    expect(users.update).toHaveBeenCalledWith('user-1', {
      twoFactorFailedCount: 0,
      twoFactorLockedUntil: null,
    });
  });

  it('garde l’essai compté quand le code est faux', async () => {
    totp.verify.mockReturnValue(false);

    const result = await service.verify(user, '000000', now);

    expect(result).toEqual({
      ok: false,
      error: { code: 'INVALID_TWO_FACTOR_CODE' },
    });
    expect(users.update).not.toHaveBeenCalled();
  });

  it('refuse sans vérifier le code quand le compte est verrouillé', async () => {
    const until = new Date(now.getTime() + 7 * 60 * 1000);
    updateBuilder.execute.mockResolvedValue({ affected: 0 });
    users.findOne.mockResolvedValue({
      id: 'user-1',
      twoFactorLockedUntil: until,
    });

    const result = await service.verify(user, '123456', now);

    expect(result).toEqual({
      ok: false,
      error: { code: 'TWO_FACTOR_LOCKED', until },
    });
    expect(totp.verify).not.toHaveBeenCalled();
    expect(users.update).not.toHaveBeenCalled();
  });
});
