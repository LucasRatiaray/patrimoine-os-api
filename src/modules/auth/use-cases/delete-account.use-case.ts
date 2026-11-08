import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { MailService } from '../../../core/mail/mail.service';
import { ok, err, type Result } from '../../../shared/result';
import { User } from '../../users/entities/user.entity';
import { AccountEraser } from '../services/account-eraser.service';
import { PasswordHasherService } from '../services/password-hasher.service';

export type DeleteAccountError =
  | { code: 'USER_NOT_FOUND' }
  | { code: 'INVALID_PASSWORD' }
  | { code: 'PASSWORD_NOT_SET' };

export type ConfirmAccountDeletionError = { code: 'INVALID_OR_EXPIRED_TOKEN' };

const DELETION_PURPOSE = 'account_deletion';
const DELETION_LINK_TTL = '30m';

/** Suppression confirmée par le mot de passe du compte. */
@Injectable()
export class DeleteAccountUseCase {
  constructor(
    @InjectRepository(User)
    private readonly users: Repository<User>,
    private readonly passwordHasher: PasswordHasherService,
    private readonly eraser: AccountEraser,
  ) {}

  async execute(
    userId: string,
    passwordAttempt: string,
  ): Promise<Result<void, DeleteAccountError>> {
    const user = await this.users
      .createQueryBuilder('user')
      .addSelect('user.passwordHash')
      .where('user.id = :id', { id: userId })
      .getOne();

    if (!user) {
      return err({ code: 'USER_NOT_FOUND' });
    }

    // Compte sans mot de passe connu (créé avec Google) : confirmation par e-mail.
    if (!user.passwordSet) {
      return err({ code: 'PASSWORD_NOT_SET' });
    }

    // verify(hash, clair) : l'ordre inverse faisait échouer argon2 (500).
    const isValidPassword = await this.passwordHasher.verify(
      user.passwordHash,
      passwordAttempt,
    );

    if (!isValidPassword) {
      return err({ code: 'INVALID_PASSWORD' });
    }

    await this.eraser.erase(userId);
    return ok(undefined);
  }
}

/**
 * Suppression sans mot de passe : un lien signé, valable 30 minutes, est
 * envoyé à l'adresse du compte. Le recevoir prouve l'accès à la boîte mail,
 * comme pour la réinitialisation du mot de passe.
 */
@Injectable()
export class RequestAccountDeletionUseCase {
  constructor(
    @InjectRepository(User)
    private readonly users: Repository<User>,
    private readonly jwt: JwtService,
    private readonly mail: MailService,
  ) {}

  async execute(
    userId: string,
  ): Promise<Result<void, { code: 'USER_NOT_FOUND' }>> {
    const user = await this.users.findOne({ where: { id: userId } });
    if (!user) {
      return err({ code: 'USER_NOT_FOUND' });
    }

    const token = await this.jwt.signAsync(
      { sub: user.id, email: user.email, purpose: DELETION_PURPOSE },
      { expiresIn: DELETION_LINK_TTL },
    );
    await this.mail.sendAccountDeletionEmail(user.email, user.firstName, token);
    return ok(undefined);
  }
}

/** Confirmation depuis le lien reçu par e-mail. */
@Injectable()
export class ConfirmAccountDeletionUseCase {
  constructor(
    @InjectRepository(User)
    private readonly users: Repository<User>,
    private readonly jwt: JwtService,
    private readonly eraser: AccountEraser,
  ) {}

  async execute(
    token: string,
  ): Promise<Result<void, ConfirmAccountDeletionError>> {
    let payload: { sub: string; email: string; purpose: string };
    try {
      payload = await this.jwt.verifyAsync(token);
    } catch {
      return err({ code: 'INVALID_OR_EXPIRED_TOKEN' });
    }
    if (payload.purpose !== DELETION_PURPOSE) {
      return err({ code: 'INVALID_OR_EXPIRED_TOKEN' });
    }

    // Lien déjà utilisé (compte disparu) ou adresse changée depuis l'envoi.
    const user = await this.users.findOne({ where: { id: payload.sub } });
    if (!user || user.email !== payload.email) {
      return err({ code: 'INVALID_OR_EXPIRED_TOKEN' });
    }

    await this.eraser.erase(user.id);
    return ok(undefined);
  }
}
