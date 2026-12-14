import { createHash, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { Env } from '../../../core/config/env.config';
import { User } from '../../users/entities/user.entity';
import { RefreshToken } from '../entities/refresh-token.entity';

export type TokenPair = {
  accessToken: string;
  refreshToken: string;
};

const REFRESH_TOKEN_BYTES = 32;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

@Injectable()
export class TokenService {
  constructor(
    @InjectRepository(RefreshToken)
    private readonly refreshTokens: Repository<RefreshToken>,
    private readonly jwt: JwtService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  hash(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  async issuePair(
    user: User,
    userAgent: string | null,
    now: Date = new Date(),
  ): Promise<TokenPair> {
    const accessToken = await this.jwt.signAsync({
      sub: user.id,
      role: user.role,
    });

    const refreshToken = randomBytes(REFRESH_TOKEN_BYTES).toString('base64url');
    const ttlDays = this.config.get('REFRESH_TOKEN_TTL_DAYS', { infer: true });

    await this.refreshTokens.insert({
      userId: user.id,
      tokenHash: this.hash(refreshToken),
      userAgent,
      expiresAt: new Date(now.getTime() + ttlDays * MS_PER_DAY),
    });

    return { accessToken, refreshToken };
  }

  async generateEmailVerificationToken(
    userId: string,
    email: string,
  ): Promise<string> {
    return this.jwt.signAsync(
      { sub: userId, email, purpose: 'verify_email' },
      { expiresIn: '24h' },
    );
  }

  async verifyEmailVerificationToken(
    token: string,
  ): Promise<{ sub: string; email: string }> {
    const payload = await this.jwt.verifyAsync<{
      sub: string;
      email: string;
      purpose: string;
    }>(token);
    if (payload.purpose !== 'verify_email') {
      throw new Error('Invalid token purpose');
    }
    return payload;
  }

  async generatePasswordResetToken(
    userId: string,
    email: string,
  ): Promise<string> {
    return this.jwt.signAsync(
      { sub: userId, email, purpose: 'reset_password' },
      { expiresIn: '1h' },
    );
  }

  async verifyPasswordResetToken(
    token: string,
  ): Promise<{ sub: string; email: string; iat: number }> {
    const payload = await this.jwt.verifyAsync<{
      sub: string;
      email: string;
      purpose: string;
      iat: number;
    }>(token);
    if (payload.purpose !== 'reset_password') {
      throw new Error('Invalid token purpose');
    }
    return payload;
  }

  async generateMagicLinkToken(userId: string, email: string): Promise<string> {
    return this.jwt.signAsync(
      { sub: userId, email, purpose: 'magic_link' },
      { expiresIn: '15m' },
    );
  }

  async verifyMagicLinkToken(
    token: string,
  ): Promise<{ sub: string; email: string; iat: number }> {
    const payload = await this.jwt.verifyAsync<{
      sub: string;
      email: string;
      purpose: string;
      iat: number;
    }>(token);
    if (payload.purpose !== 'magic_link') {
      throw new Error('Invalid token purpose');
    }
    return payload;
  }
}
