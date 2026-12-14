import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { randomBytes, randomUUID } from 'node:crypto';
import { IsNull, QueryFailedError, Repository } from 'typeorm';
import { err, ok, type Result } from '../../../shared/result';
import { User, UserRole, UserStatus } from '../../users/entities/user.entity';
import { RefreshToken } from '../entities/refresh-token.entity';
import type { GoogleIdentity } from '../oauth/google-oauth.client';
import { PasswordHasherService } from '../services/password-hasher.service';
import { TokenService, type TokenPair } from '../services/token.service';
import { TwoFactorAttemptsService } from '../services/two-factor-attempts.service';

/** Rôle choisi à l'inscription par Google ; absent depuis la page de connexion. */
export type SignupRole = UserRole.Owner | UserRole.Tenant;

export type GoogleSignInError =
  | { code: 'EMAIL_NOT_VERIFIED' }
  | { code: 'ACCOUNT_NOT_FOUND' }
  | { code: 'ACCOUNT_NOT_ACTIVE' }
  | { code: 'ACCOUNT_UNAVAILABLE' };

export type CompleteGoogleLoginError =
  | { code: 'INVALID_TICKET' }
  | { code: 'ACCOUNT_NOT_ACTIVE' }
  | { code: 'TWO_FACTOR_REQUIRED' }
  | { code: 'INVALID_TWO_FACTOR_CODE' }
  | { code: 'TWO_FACTOR_LOCKED'; until: Date };

const TICKET_PURPOSE = 'google_login';
const TICKET_TTL_S = 120;

const isUniqueViolation = (error: unknown) =>
  error instanceof QueryFailedError &&
  (error.driverError as { code?: string } | undefined)?.code === '23505';

/**
 * Retour de Google : retrouve le compte (par identifiant Google, sinon par
 * e-mail vérifié, qu'on relie alors), ou le crée si un rôle a été choisi.
 * Renvoie un ticket court à échanger par le front contre la session : les
 * jetons ne transitent jamais dans une URL.
 */
@Injectable()
export class GoogleSignInUseCase {
  constructor(
    @InjectRepository(User)
    private readonly users: Repository<User>,
    @InjectRepository(RefreshToken)
    private readonly refreshTokens: Repository<RefreshToken>,
    private readonly hasher: PasswordHasherService,
    private readonly jwt: JwtService,
  ) {}

  async execute(
    identity: GoogleIdentity,
    role: SignupRole | null,
  ): Promise<Result<{ ticket: string; created: boolean }, GoogleSignInError>> {
    // Sans e-mail vérifié par Google, on ne peut ni relier ni créer un compte.
    if (!identity.emailVerified) {
      return err({ code: 'EMAIL_NOT_VERIFIED' });
    }

    let user =
      (await this.users.findOne({ where: { googleId: identity.sub } })) ??
      (await this.users.findOne({ where: { email: identity.email } }));
    let created = false;

    if (user === null) {
      if (role === null) {
        return err({ code: 'ACCOUNT_NOT_FOUND' });
      }
      try {
        user = await this.users.save(
          this.users.create({
            email: identity.email,
            // Le compte se connecte par Google (ou définit un mot de passe
            // via « mot de passe oublié »).
            passwordHash: await this.unusablePassword(),
            firstName: identity.givenName.slice(0, 100) || 'Utilisateur',
            lastName: identity.familyName.slice(0, 100),
            role,
            status: UserStatus.Active,
            emailVerifiedAt: new Date(),
            lastPasswordChangeAt: new Date(),
            passwordSet: false,
            googleId: identity.sub,
          }),
        );
        created = true;
      } catch (error) {
        // E-mail encore pris par un compte supprimé.
        if (isUniqueViolation(error))
          return err({ code: 'ACCOUNT_UNAVAILABLE' });
        throw error;
      }
    } else {
      if (!user.isActive()) return err({ code: 'ACCOUNT_NOT_ACTIVE' });
      // Compte déjà relié à un autre compte Google : on ne le détourne pas.
      if (user.googleId !== null && user.googleId !== identity.sub) {
        return err({ code: 'ACCOUNT_UNAVAILABLE' });
      }
      if (!user.isEmailVerified()) {
        // Compte jamais vérifié : son mot de passe a pu être choisi par
        // quelqu'un qui a utilisé cette adresse sans la posséder. Google
        // prouve que l'adresse est à cette personne : on invalide ce mot de
        // passe et ses sessions (pré-détournement de compte).
        const now = new Date();
        await this.users.update(user.id, {
          googleId: identity.sub,
          emailVerifiedAt: now,
          passwordHash: await this.unusablePassword(),
          passwordSet: false,
          lastPasswordChangeAt: now,
        });
        await this.refreshTokens.update(
          { userId: user.id, revokedAt: IsNull() },
          { revokedAt: now },
        );
      } else if (user.googleId !== identity.sub) {
        await this.users.update(user.id, { googleId: identity.sub });
      }
    }

    const ticket = await this.jwt.signAsync(
      { sub: user.id, purpose: TICKET_PURPOSE, jti: randomUUID() },
      { expiresIn: TICKET_TTL_S },
    );
    return ok({ ticket, created });
  }

  /** Mot de passe que personne ne connaît : « mot de passe oublié » permet d'en définir un. */
  private unusablePassword(): Promise<string> {
    return this.hasher.hash(randomBytes(32).toString('base64url'));
  }
}

/**
 * Échange le ticket contre la session (même réponse qu'une connexion), après
 * le code TOTP si la double authentification est activée. Un ticket ne sert
 * qu'une fois : il est consommé à la connexion réussie.
 */
@Injectable()
export class CompleteGoogleLoginUseCase {
  /** Tickets déjà utilisés, jusqu'à leur expiration (instance unique). */
  private readonly usedTickets = new Map<string, number>();

  constructor(
    @InjectRepository(User)
    private readonly users: Repository<User>,
    private readonly jwt: JwtService,
    private readonly tokens: TokenService,
    private readonly twoFactorAttempts: TwoFactorAttemptsService,
  ) {}

  async execute(
    ticket: string,
    twoFactorCode: string | undefined,
    userAgent: string | null,
  ): Promise<
    Result<{ user: User; tokens: TokenPair }, CompleteGoogleLoginError>
  > {
    let payload: { sub: string; purpose: string; jti: string; exp: number };
    try {
      payload = await this.jwt.verifyAsync(ticket);
    } catch {
      return err({ code: 'INVALID_TICKET' });
    }
    this.forgetExpired();
    if (
      payload.purpose !== TICKET_PURPOSE ||
      this.usedTickets.has(payload.jti)
    ) {
      return err({ code: 'INVALID_TICKET' });
    }

    const user = await this.users
      .createQueryBuilder('user')
      .addSelect('user.twoFactorSecret')
      .where('user.id = :id', { id: payload.sub })
      .getOne();
    if (!user) return err({ code: 'INVALID_TICKET' });
    if (!user.isActive()) return err({ code: 'ACCOUNT_NOT_ACTIVE' });

    if (user.twoFactorEnabled) {
      if (!twoFactorCode) return err({ code: 'TWO_FACTOR_REQUIRED' });
      const checked = await this.twoFactorAttempts.verify(user, twoFactorCode);
      if (!checked.ok) return err(checked.error);
    }

    this.usedTickets.set(payload.jti, payload.exp);
    await this.users.update(user.id, {
      failedLoginCount: 0,
      lockedUntil: null,
      lastLoginAt: new Date(),
    });
    return ok({ user, tokens: await this.tokens.issuePair(user, userAgent) });
  }

  private forgetExpired(): void {
    const now = Math.floor(Date.now() / 1000);
    for (const [jti, exp] of this.usedTickets) {
      if (exp < now) this.usedTickets.delete(jti);
    }
  }
}
