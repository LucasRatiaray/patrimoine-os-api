import type { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { Repository } from 'typeorm';
import type { Env } from '../../../core/config/env.config';
import { type User, UserRole } from '../../users/entities/user.entity';
import type { RefreshToken } from '../entities/refresh-token.entity';
import { isAccessTokenPayload } from '../types/access-token-payload';
import { TokenService } from './token.service';

describe('TokenService', () => {
  const jwt = new JwtService({ secret: 'secret-de-test' });
  const insert = jest.fn().mockResolvedValue(undefined);
  const service = new TokenService(
    { insert } as unknown as Repository<RefreshToken>,
    jwt,
    { get: () => 7 } as unknown as ConfigService<Env, true>,
  );

  beforeEach(() => insert.mockClear());

  it('ne garde en base que l’empreinte du jeton de rafraîchissement', async () => {
    const now = new Date('2026-12-01T00:00:00Z');
    const pair = await service.issuePair(
      { id: 'user-1', role: UserRole.Owner } as User,
      'Jest',
      now,
    );

    expect(insert).toHaveBeenCalledWith({
      userId: 'user-1',
      tokenHash: service.hash(pair.refreshToken),
      userAgent: 'Jest',
      expiresAt: new Date('2026-12-08T00:00:00Z'),
    });
    expect(JSON.stringify(insert.mock.calls)).not.toContain(pair.refreshToken);
    expect(isAccessTokenPayload(jwt.verify(pair.accessToken))).toBe(true);
  });

  const kinds = {
    'vérification d’e-mail': {
      generate: () => service.generateEmailVerificationToken('user-1', 'a@b.c'),
      verify: (token: string) => service.verifyEmailVerificationToken(token),
    },
    réinitialisation: {
      generate: () => service.generatePasswordResetToken('user-1', 'a@b.c'),
      verify: (token: string) => service.verifyPasswordResetToken(token),
    },
    'lien magique': {
      generate: () => service.generateMagicLinkToken('user-1', 'a@b.c'),
      verify: (token: string) => service.verifyMagicLinkToken(token),
    },
  };

  it.each(Object.entries(kinds))(
    'n’accepte un jeton de %s que pour cet usage',
    async (name, { generate, verify }) => {
      const token = await generate();
      await expect(verify(token)).resolves.toMatchObject({
        sub: 'user-1',
        email: 'a@b.c',
      });
      // Il ne doit jamais servir de jeton d'accès, ni remplacer un autre lien.
      expect(isAccessTokenPayload(jwt.verify(token))).toBe(false);
      for (const [other, kind] of Object.entries(kinds)) {
        if (other !== name) {
          await expect(kind.verify(token)).rejects.toThrow(
            'Invalid token purpose',
          );
        }
      }
    },
  );
});
