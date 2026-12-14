import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { isConsumedSince } from '../services/single-use-token';
import { TokenService, type TokenPair } from '../services/token.service';
import { TwoFactorAttemptsService } from '../services/two-factor-attempts.service';
import { ok, err, type Result } from '../../../shared/result';

export type VerifyMagicLinkError =
  | { code: 'INVALID_OR_EXPIRED_TOKEN' }
  | { code: 'USER_NOT_FOUND' }
  | { code: 'ACCOUNT_NOT_ACTIVE' }
  | { code: 'TWO_FACTOR_REQUIRED' }
  | { code: 'INVALID_TWO_FACTOR_CODE' }
  | { code: 'TWO_FACTOR_LOCKED'; until: Date };

@Injectable()
export class VerifyMagicLinkUseCase {
  constructor(
    @InjectRepository(User)
    private readonly users: Repository<User>,
    private readonly tokenService: TokenService,
    private readonly twoFactorAttempts: TwoFactorAttemptsService,
  ) {}

  async execute(
    token: string,
    twoFactorCode?: string,
    userAgent?: string | null,
  ): Promise<Result<{ user: User; tokens: TokenPair }, VerifyMagicLinkError>> {
    let payload: { sub: string; email: string; iat: number };
    try {
      payload = await this.tokenService.verifyMagicLinkToken(token);
    } catch {
      return err({ code: 'INVALID_OR_EXPIRED_TOKEN' });
    }

    const user = await this.users
      .createQueryBuilder('user')
      .addSelect('user.twoFactorSecret')
      .where('user.id = :id', { id: payload.sub })
      .getOne();

    if (!user) {
      return err({ code: 'USER_NOT_FOUND' });
    }

    if (!user.isActive()) {
      return err({ code: 'ACCOUNT_NOT_ACTIVE' });
    }

    // Lien à usage unique : déjà consommé si une connexion a eu lieu depuis.
    if (isConsumedSince(payload.iat, user.lastLoginAt)) {
      return err({ code: 'INVALID_OR_EXPIRED_TOKEN' });
    }

    // Si 2FA activé, vérifier le code TOTP
    if (user.twoFactorEnabled) {
      if (!twoFactorCode) {
        return err({ code: 'TWO_FACTOR_REQUIRED' });
      }
      const checked = await this.twoFactorAttempts.verify(user, twoFactorCode);
      if (!checked.ok) {
        return err(checked.error);
      }
    }

    // Réinitialiser les échecs et mettre à jour la date de connexion
    await this.users.update(user.id, {
      failedLoginCount: 0,
      lockedUntil: null,
      lastLoginAt: new Date(),
      emailVerifiedAt: user.emailVerifiedAt ?? new Date(),
    });

    const tokens = await this.tokenService.issuePair(user, userAgent ?? null);

    return ok({ user, tokens });
  }
}
