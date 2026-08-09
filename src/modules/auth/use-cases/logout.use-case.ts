import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { RefreshToken } from '../entities/refresh-token.entity';
import { TokenService } from '../services/token.service';

@Injectable()
export class LogoutUseCase {
  constructor(
    @InjectRepository(RefreshToken)
    private readonly refreshTokens: Repository<RefreshToken>,
    private readonly tokens: TokenService,
  ) {}

  async execute(presentedToken: string, now: Date = new Date()): Promise<void> {
    await this.refreshTokens.update(
      { tokenHash: this.tokens.hash(presentedToken), revokedAt: IsNull() },
      { revokedAt: now },
    );
  }
}
