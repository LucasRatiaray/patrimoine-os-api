import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { err, ok, type Result } from '../../../shared/result';
import { User } from '../../users/entities/user.entity';
import { PasswordHasherService } from '../services/password-hasher.service';
import { TokenService } from '../services/token.service';

export type ResetPasswordError =
  { code: 'INVALID_OR_EXPIRED_TOKEN' } | { code: 'USER_NOT_FOUND' };

@Injectable()
export class ResetPasswordUseCase {
  constructor(
    @InjectRepository(User)
    private readonly users: Repository<User>,
    private readonly passwordHasher: PasswordHasherService,
    private readonly tokenService: TokenService,
  ) {}

  async execute(
    token: string,
    newPassword: string,
  ): Promise<Result<User, ResetPasswordError>> {
    let payload: { sub: string; email: string };

    try {
      payload = await this.tokenService.verifyPasswordResetToken(token);
    } catch {
      return err({ code: 'INVALID_OR_EXPIRED_TOKEN' });
    }

    const user = await this.users.findOne({ where: { id: payload.sub } });
    if (!user) {
      return err({ code: 'USER_NOT_FOUND' });
    }

    user.passwordHash = await this.passwordHasher.hash(newPassword);
    user.lastPasswordChangeAt = new Date();
    user.passwordSet = true;
    user.failedLoginCount = 0;
    user.lockedUntil = null;

    await this.users.save(user);

    return ok(user);
  }
}
