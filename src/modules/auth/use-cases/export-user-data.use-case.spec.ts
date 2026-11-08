import { Repository } from 'typeorm';
import { User, UserRole, UserStatus } from '../../users/entities/user.entity';
import type { PersonalDataCollector } from '../../privacy/personal-data.collector';
import { ExportUserDataUseCase } from './export-user-data.use-case';

describe('ExportUserDataUseCase', () => {
  let useCase: ExportUserDataUseCase;
  let users: { findOne: jest.Mock };
  let businessData: { collect: jest.Mock };

  beforeEach(() => {
    users = { findOne: jest.fn() };
    businessData = {
      collect: jest.fn().mockResolvedValue({ properties: [], leases: [] }),
    };
    useCase = new ExportUserDataUseCase(
      users as unknown as Repository<User>,
      businessData as unknown as PersonalDataCollector,
    );
  });

  it('retourne les données personnelles de l’utilisateur pour la portabilité RGPD', async () => {
    const mockUser = {
      id: 'user-uuid-1',
      email: 'jean.dupont@example.com',
      firstName: 'Jean',
      lastName: 'Dupont',
      phoneNumber: '0601020304',
      role: UserRole.Owner,
      status: UserStatus.Active,
      isEmailVerified: () => true,
      emailVerifiedAt: new Date('2026-01-01'),
      twoFactorEnabled: true,
      lastPasswordChangeAt: new Date('2026-01-01'),
      lastLoginAt: new Date('2026-02-01'),
      createdAt: new Date('2026-01-01'),
      updatedAt: new Date('2026-02-01'),
      failedLoginCount: 0,
      lockedUntil: null,
    };
    users.findOne.mockResolvedValue(mockUser);

    const result = await useCase.execute('user-uuid-1');

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.user.email).toBe('jean.dupont@example.com');
      expect(result.value.rgpdNotice).toContain('Article 20');
      expect(businessData.collect).toHaveBeenCalledWith(mockUser);
      expect(result.value.businessData).toEqual({ properties: [], leases: [] });
      expect(result.value.securityAndPrivacyAudit.rights.erasure).toContain(
        'Article 17',
      );
    }
  });

  it('renvoie USER_NOT_FOUND si l’utilisateur n’existe pas', async () => {
    users.findOne.mockResolvedValue(null);

    const result = await useCase.execute('unknown-id');

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('USER_NOT_FOUND');
    }
  });
});
