import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { err, ok, type Result } from '../../../shared/result';
import { User } from '../../users/entities/user.entity';
import { TokenService } from '../services/token.service';

export type VerifyEmailError =
  { code: 'INVALID_OR_EXPIRED_TOKEN' } | { code: 'USER_NOT_FOUND' };

@Injectable()
export class VerifyEmailUseCase {
  constructor(
    @InjectRepository(User)
    private readonly users: Repository<User>,
    private readonly tokenService: TokenService,
  ) {}

  async execute(token: string): Promise<Result<User, VerifyEmailError>> {
    let payload: { sub: string; email: string };

    try {
      payload = await this.tokenService.verifyEmailVerificationToken(token);
    } catch {
      return err({ code: 'INVALID_OR_EXPIRED_TOKEN' });
    }

    const user = await this.users.findOne({ where: { id: payload.sub } });
    if (!user) {
      return err({ code: 'USER_NOT_FOUND' });
    }

    if (!user.emailVerifiedAt) {
      user.emailVerifiedAt = new Date();
      await this.users.save(user);
    }

    return ok(user);
  }
}
