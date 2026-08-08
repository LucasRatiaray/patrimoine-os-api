import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { err, ok, type Result } from '../../../shared/result';
import { User } from '../../users/entities/user.entity';
import { RefreshToken } from '../entities/refresh-token.entity';
import { TokenService, type TokenPair } from '../services/token.service';

export type RefreshError =
  | { code: 'INVALID_REFRESH_TOKEN' }
  | { code: 'TOKEN_REUSED' }
  | { code: 'ACCOUNT_NOT_ACTIVE' };

@Injectable()
export class RefreshUseCase {
  constructor(
    @InjectRepository(RefreshToken)
    private readonly refreshTokens: Repository<RefreshToken>,
    @InjectRepository(User)
    private readonly users: Repository<User>,
    private readonly tokens: TokenService,
  ) {}

  async execute(
    presentedToken: string,
    userAgent: string | null,
  ): Promise<Result<TokenPair, RefreshError>> {
    const now = new Date();

    const stored = await this.refreshTokens.findOne({
      where: { tokenHash: this.tokens.hash(presentedToken) },
    });

    if (stored === null || stored.isRevoked() || stored.isExpired(now)) {
      return err({ code: 'INVALID_REFRESH_TOKEN' });
    }

    if (stored.isUsed()) {
      await this.revokeEverySessionOf(stored.userId, now);
      return err({ code: 'TOKEN_REUSED' });
    }

    const user = await this.users.findOne({ where: { id: stored.userId } });

    if (user === null || !user.isActive()) {
      return err({ code: 'ACCOUNT_NOT_ACTIVE' });
    }

    const claimed = await this.refreshTokens.update(
      { id: stored.id, usedAt: IsNull() },
      { usedAt: now },
    );

    // Deux requêtes concurrentes ont lu la même ligne : seule la base peut
    // arbitrer laquelle l'a réellement consommée.
    if (claimed.affected !== 1) {
      await this.revokeEverySessionOf(stored.userId, now);
      return err({ code: 'TOKEN_REUSED' });
    }

    return ok(await this.tokens.issuePair(user, userAgent, now));
  }

  private async revokeEverySessionOf(userId: string, now: Date): Promise<void> {
    await this.refreshTokens.update(
      { userId, revokedAt: IsNull() },
      { revokedAt: now },
    );
  }
}
