import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { err, ok, type Result } from '../../../shared/result';
import { User } from '../../users/entities/user.entity';
import { RefreshToken } from '../entities/refresh-token.entity';
import { PasswordHasherService } from '../services/password-hasher.service';
import { isConsumedSince } from '../services/single-use-token';
import { TokenService } from '../services/token.service';

export type ResetPasswordError =
  | { code: 'INVALID_OR_EXPIRED_TOKEN' }
  | { code: 'USER_NOT_FOUND' }
  | { code: 'SAME_PASSWORD' };

@Injectable()
export class ResetPasswordUseCase {
  constructor(
    @InjectRepository(User)
    private readonly users: Repository<User>,
    @InjectRepository(RefreshToken)
    private readonly refreshTokens: Repository<RefreshToken>,
    private readonly passwordHasher: PasswordHasherService,
    private readonly tokenService: TokenService,
  ) {}

  async execute(
    token: string,
    newPassword: string,
  ): Promise<Result<User, ResetPasswordError>> {
    let payload: { sub: string; email: string; iat: number };

    try {
      payload = await this.tokenService.verifyPasswordResetToken(token);
    } catch {
      return err({ code: 'INVALID_OR_EXPIRED_TOKEN' });
    }

    const user = await this.users
      .createQueryBuilder('user')
      .addSelect('user.passwordHash')
      .where('user.id = :id', { id: payload.sub })
      .getOne();
    if (!user) {
      return err({ code: 'USER_NOT_FOUND' });
    }

    // Lien à usage unique : déjà consommé si le mot de passe a changé depuis.
    if (isConsumedSince(payload.iat, user.lastPasswordChangeAt)) {
      return err({ code: 'INVALID_OR_EXPIRED_TOKEN' });
    }

    // Renouvellement imposé tous les 60 jours : remettre le même mot de passe
    // le contournerait.
    if (
      user.passwordSet &&
      (await this.passwordHasher.verify(user.passwordHash, newPassword))
    ) {
      return err({ code: 'SAME_PASSWORD' });
    }

    user.passwordHash = await this.passwordHasher.hash(newPassword);
    user.lastPasswordChangeAt = new Date();
    user.passwordSet = true;
    user.failedLoginCount = 0;
    user.lockedUntil = null;

    await this.users.save(user);

    // Les sessions ouvertes avec l'ancien mot de passe ne doivent pas survivre.
    await this.refreshTokens.update(
      { userId: user.id, revokedAt: IsNull() },
      { revokedAt: new Date() },
    );

    return ok(user);
  }
}
