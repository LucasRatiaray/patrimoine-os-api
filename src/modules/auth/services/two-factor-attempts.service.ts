import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { err, ok, type Result } from '../../../shared/result';
import { User } from '../../users/entities/user.entity';
import { TwoFactorService } from './two-factor.service';

export const MAX_TWO_FACTOR_FAILURES = 5;
export const TWO_FACTOR_LOCK_MS = 15 * 60 * 1000;

export type TwoFactorAttemptError =
  | { code: 'INVALID_TWO_FACTOR_CODE' }
  | { code: 'TWO_FACTOR_LOCKED'; until: Date };

/**
 * Vérifie un code TOTP en limitant les essais par compte (et non plus
 * seulement par IP) : après {@link MAX_TWO_FACTOR_FAILURES} codes faux
 * d'affilée, la vérification est refusée pendant {@link TWO_FACTOR_LOCK_MS},
 * quel que soit le chemin (mot de passe, lien magique, Google, désactivation).
 *
 * Chaque essai est d'abord réservé par un seul UPDATE conditionnel, avant de
 * vérifier le code : des requêtes parallèles ne peuvent donc pas dépasser la
 * limite. Un code juste remet le compteur à zéro.
 */
@Injectable()
export class TwoFactorAttemptsService {
  constructor(
    @InjectRepository(User)
    private readonly users: Repository<User>,
    private readonly twoFactor: TwoFactorService,
  ) {}

  async verify(
    user: Pick<User, 'id' | 'twoFactorSecret'>,
    code: string,
    now: Date = new Date(),
  ): Promise<Result<void, TwoFactorAttemptError>> {
    const reserved = await this.users
      .createQueryBuilder()
      .update(User)
      .set({
        // Un verrou échu repart de zéro : cet essai est le premier.
        twoFactorFailedCount: () =>
          `CASE WHEN "two_factor_locked_until" IS NOT NULL THEN 1 ELSE "two_factor_failed_count" + 1 END`,
        twoFactorLockedUntil: () =>
          `CASE WHEN "two_factor_locked_until" IS NULL AND "two_factor_failed_count" + 1 >= :max THEN CAST(:lockUntil AS timestamptz) ELSE NULL END`,
      })
      .where('id = :id', { id: user.id })
      .andWhere(
        '("two_factor_locked_until" IS NULL OR "two_factor_locked_until" <= CAST(:now AS timestamptz))',
      )
      .setParameters({
        max: MAX_TWO_FACTOR_FAILURES,
        lockUntil: new Date(now.getTime() + TWO_FACTOR_LOCK_MS),
        now,
      })
      .execute();

    if (!reserved.affected) {
      const current = await this.users.findOne({
        where: { id: user.id },
        select: { id: true, twoFactorLockedUntil: true },
      });
      return err({
        code: 'TWO_FACTOR_LOCKED',
        until:
          current?.twoFactorLockedUntil ??
          new Date(now.getTime() + TWO_FACTOR_LOCK_MS),
      });
    }

    if (!this.twoFactor.verify(code, user.twoFactorSecret ?? '')) {
      return err({ code: 'INVALID_TWO_FACTOR_CODE' });
    }

    await this.users.update(user.id, {
      twoFactorFailedCount: 0,
      twoFactorLockedUntil: null,
    });
    return ok(undefined);
  }
}
