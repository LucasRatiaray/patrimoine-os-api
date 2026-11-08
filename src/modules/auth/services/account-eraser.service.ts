import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { FileStorageService } from '../../../core/storage/file-storage.service';
import { PersonalDataCollector } from '../../privacy/personal-data.collector';
import { User } from '../../users/entities/user.entity';
import { RefreshToken } from '../entities/refresh-token.entity';

/**
 * Effacement définitif d'un compte (Art. 17 RGPD), quelle que soit la façon
 * dont la demande a été confirmée (mot de passe ou lien envoyé par e-mail).
 */
@Injectable()
export class AccountEraser {
  constructor(
    @InjectRepository(User)
    private readonly users: Repository<User>,
    @InjectRepository(RefreshToken)
    private readonly refreshTokens: Repository<RefreshToken>,
    private readonly personalData: PersonalDataCollector,
    private readonly storage: FileStorageService,
  ) {}

  async erase(userId: string): Promise<void> {
    await this.refreshTokens.delete({ userId });

    // Les lignes partent en cascade avec le compte, pas les fichiers :
    // on relève leurs clés avant l'effacement.
    const files = await this.personalData.storageKeysToErase(userId);
    await this.users.delete(userId);
    await Promise.all(files.map((key) => this.storage.remove(key)));
  }
}
