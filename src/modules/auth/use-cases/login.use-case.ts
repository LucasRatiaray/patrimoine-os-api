import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { err, ok, type Result } from '../../../shared/result';
import { User } from '../../users/entities/user.entity';
import { LoginDto } from '../dto/login.dto';
import { PasswordHasherService } from '../services/password-hasher.service';
import { TokenService, type TokenPair } from '../services/token.service';
import { TwoFactorAttemptsService } from '../services/two-factor-attempts.service';

export type LoginError =
  | { code: 'INVALID_CREDENTIALS' }
  | { code: 'ACCOUNT_LOCKED'; until: Date }
  | { code: 'ACCOUNT_NOT_ACTIVE' }
  | { code: 'EMAIL_NOT_VERIFIED' }
  | { code: 'PASSWORD_EXPIRED' }
  | { code: 'TWO_FACTOR_REQUIRED' }
  | { code: 'INVALID_TWO_FACTOR_CODE' }
  | { code: 'TWO_FACTOR_LOCKED'; until: Date };

const MAX_FAILED_ATTEMPTS = 5;
const LOCK_DURATION_MS = 15 * 60 * 1000;

/** Hash de référence contre lequel on vérifie un mot de passe quand l'email est inconnu, pour que la réponse coûte le même temps que dans le cas nominal. */
const DUMMY_HASH =
  '$argon2id$v=19$m=65536,p=4,t=3$eIA438U+V+q6nkiOJsYh/A$svbp7E3dqgJJvxML23cR92Pl6Gx3gPMC+qYifuMAROk';

@Injectable()
export class LoginUseCase {
  constructor(
    @InjectRepository(User)
    private readonly users: Repository<User>,
    private readonly passwordHasher: PasswordHasherService,
    private readonly tokens: TokenService,
    private readonly twoFactorAttempts: TwoFactorAttemptsService,
  ) {}

  async execute(
    dto: LoginDto,
    userAgent: string | null,
  ): Promise<Result<TokenPair, LoginError>> {
    const now = new Date();

    const user = await this.users
      .createQueryBuilder('user')
      .addSelect('user.passwordHash')
      .addSelect('user.twoFactorSecret')
      .where('user.email = :email', { email: dto.email })
      .getOne();

    if (!user) {
      await this.passwordHasher.verify(DUMMY_HASH, dto.password);
      return err({ code: 'INVALID_CREDENTIALS' });
    }

    const { lockedUntil } = user;
    if (lockedUntil !== null) {
      if (user.isLocked(now)) {
        return err({ code: 'ACCOUNT_LOCKED', until: lockedUntil });
      }
      user.failedLoginCount = 0;
      user.lockedUntil = null;
    }

    const isPasswordValid = await this.passwordHasher.verify(
      user.passwordHash,
      dto.password,
    );

    if (!isPasswordValid) {
      user.failedLoginCount += 1;
      if (user.failedLoginCount >= MAX_FAILED_ATTEMPTS) {
        user.lockedUntil = new Date(now.getTime() + LOCK_DURATION_MS);
      }
      await this.users.update(user.id, {
        failedLoginCount: user.failedLoginCount,
        lockedUntil: user.lockedUntil,
      });
      return err({ code: 'INVALID_CREDENTIALS' });
    }

    if (!user.isActive()) {
      return err({ code: 'ACCOUNT_NOT_ACTIVE' });
    }

    if (!user.isEmailVerified()) {
      return err({ code: 'EMAIL_NOT_VERIFIED' });
    }

    if (user.mustChangePassword(now)) {
      return err({ code: 'PASSWORD_EXPIRED' });
    }

    if (user.twoFactorEnabled) {
      if (!dto.twoFactorCode) {
        return err({ code: 'TWO_FACTOR_REQUIRED' });
      }
      const checked = await this.twoFactorAttempts.verify(
        user,
        dto.twoFactorCode,
        now,
      );
      if (!checked.ok) {
        return err(checked.error);
      }
    }

    await this.users.update(user.id, {
      failedLoginCount: 0,
      lockedUntil: null,
      lastLoginAt: now,
    });

    return ok(await this.tokens.issuePair(user, userAgent, now));
  }
}
