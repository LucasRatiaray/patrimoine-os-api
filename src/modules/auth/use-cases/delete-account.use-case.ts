import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { RefreshToken } from '../entities/refresh-token.entity';
import { PasswordHasherService } from '../services/password-hasher.service';
import { ok, err, type Result } from '../../../shared/result';
import { FileStorageService } from '../../../core/storage/file-storage.service';
import { PersonalDataCollector } from '../../privacy/personal-data.collector';

export type DeleteAccountError =
  { code: 'USER_NOT_FOUND' } | { code: 'INVALID_PASSWORD' };

@Injectable()
export class DeleteAccountUseCase {
  constructor(
    @InjectRepository(User)
    private readonly users: Repository<User>,
    @InjectRepository(RefreshToken)
    private readonly refreshTokens: Repository<RefreshToken>,
    private readonly passwordHasher: PasswordHasherService,
    private readonly personalData: PersonalDataCollector,
    private readonly storage: FileStorageService,
  ) {}

  async execute(
    userId: string,
    passwordAttempt: string,
  ): Promise<Result<void, DeleteAccountError>> {
    const user = await this.users
      .createQueryBuilder('user')
      .addSelect('user.passwordHash')
      .where('user.id = :id', { id: userId })
      .getOne();

    if (!user) {
      return err({ code: 'USER_NOT_FOUND' });
    }

    // verify(hash, clair) : l'ordre inverse faisait échouer argon2 (500).
    const isValidPassword = await this.passwordHasher.verify(
      user.passwordHash,
      passwordAttempt,
    );

    if (!isValidPassword) {
      return err({ code: 'INVALID_PASSWORD' });
    }

    // Revoke and delete all active refresh tokens for the user
    await this.refreshTokens.delete({ userId });

    // Les lignes partent en cascade avec le compte, pas les fichiers :
    // on relève leurs clés avant l'effacement.
    const files = await this.personalData.storageKeysToErase(userId);

    // Delete user completely (Right to erasure - Art. 17 RGPD)
    await this.users.delete(userId);

    await Promise.all(files.map((key) => this.storage.remove(key)));

    return ok(undefined);
  }
}
