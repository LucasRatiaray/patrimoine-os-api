import type { Repository } from 'typeorm';
import type { MailService } from '../../../core/mail/mail.service';
import { err, ok } from '../../../shared/result';
import type { User } from '../../users/entities/user.entity';
import type { TokenService } from '../services/token.service';
import { ForgotPasswordUseCase } from './forgot-password.use-case';
import { ResendVerificationUseCase } from './resend-verification.use-case';
import { VerifyEmailUseCase } from './verify-email.use-case';

const ada = { id: 'user-1', email: 'ada@example.com', firstName: 'Ada' };

function setup(user: object | null) {
  const users = {
    findOne: jest.fn().mockResolvedValue(user),
    save: jest.fn().mockResolvedValue(undefined),
  };
  const tokens = {
    generatePasswordResetToken: jest.fn().mockResolvedValue('jeton'),
    generateEmailVerificationToken: jest.fn().mockResolvedValue('jeton'),
    verifyEmailVerificationToken: jest
      .fn()
      .mockResolvedValue({ sub: 'user-1', email: 'ada@example.com' }),
  };
  const mail = {
    sendPasswordResetEmail: jest.fn().mockResolvedValue(true),
    sendVerificationEmail: jest.fn().mockResolvedValue(true),
  };
  const repository = users as unknown as Repository<User>;
  const tokenService = tokens as unknown as TokenService;
  const mailService = mail as unknown as MailService;
  const forgot = new ForgotPasswordUseCase(
    repository,
    tokenService,
    mailService,
  );
  const resend = new ResendVerificationUseCase(
    repository,
    tokenService,
    mailService,
  );
  forgot['logger'].debug = jest.fn();
  forgot['logger'].error = jest.fn();
  resend['logger'].error = jest.fn();
  return {
    users,
    tokens,
    mail,
    forgot,
    resend,
    verify: new VerifyEmailUseCase(repository, tokenService),
  };
}

describe('ForgotPasswordUseCase', () => {
  it('envoie le lien, quelle que soit la casse de l’adresse', async () => {
    const { forgot, users, mail } = setup(ada);
    expect(await forgot.execute('  Ada@Example.com ')).toEqual(ok(undefined));
    expect(users.findOne).toHaveBeenCalledWith({
      where: { email: 'ada@example.com' },
    });
    expect(mail.sendPasswordResetEmail).toHaveBeenCalledWith(
      'ada@example.com',
      'Ada',
      'jeton',
    );
  });

  it('répond pareil pour une adresse inconnue ou en cas de panne', async () => {
    const unknown = setup(null);
    expect(await unknown.forgot.execute('x@example.com')).toEqual(
      ok(undefined),
    );
    expect(unknown.mail.sendPasswordResetEmail).not.toHaveBeenCalled();

    const broken = setup(ada);
    broken.mail.sendPasswordResetEmail.mockRejectedValue(new Error('SMTP'));
    expect(await broken.forgot.execute(ada.email)).toEqual(ok(undefined));
  });
});

describe('ResendVerificationUseCase', () => {
  it('renvoie le lien à un compte non vérifié', async () => {
    const { resend, mail } = setup({ ...ada, emailVerifiedAt: null });
    await resend.execute('ADA@example.com');
    expect(mail.sendVerificationEmail).toHaveBeenCalledWith(
      'ada@example.com',
      'Ada',
      'jeton',
    );
  });

  it.each([
    ['inconnue', null],
    ['déjà vérifiée', { ...ada, emailVerifiedAt: new Date() }],
  ])(
    'répond pareil sans rien envoyer pour une adresse %s',
    async (_l, user) => {
      const { resend, mail } = setup(user);
      expect(await resend.execute('ada@example.com')).toEqual(ok(undefined));
      expect(mail.sendVerificationEmail).not.toHaveBeenCalled();
    },
  );

  it('ne signale pas une panne d’envoi au visiteur', async () => {
    const { resend, tokens } = setup({ ...ada, emailVerifiedAt: null });
    tokens.generateEmailVerificationToken.mockRejectedValue(new Error('x'));
    expect(await resend.execute(ada.email)).toEqual(ok(undefined));
  });
});

describe('VerifyEmailUseCase', () => {
  it('vérifie l’adresse une seule fois', async () => {
    const user = { ...ada, emailVerifiedAt: null as Date | null };
    const { verify, users } = setup(user);
    expect((await verify.execute('jeton')).ok).toBe(true);
    const verifiedAt = user.emailVerifiedAt;
    expect(verifiedAt).toBeInstanceOf(Date);

    expect((await verify.execute('jeton')).ok).toBe(true);
    expect(user.emailVerifiedAt).toBe(verifiedAt);
    expect(users.save).toHaveBeenCalledTimes(1);
  });

  it('refuse un jeton invalide ou un compte supprimé', async () => {
    const invalid = setup(ada);
    invalid.tokens.verifyEmailVerificationToken.mockRejectedValue(
      new Error('expired'),
    );
    expect(await invalid.verify.execute('x')).toEqual(
      err({ code: 'INVALID_OR_EXPIRED_TOKEN' }),
    );
    expect(await setup(null).verify.execute('jeton')).toEqual(
      err({ code: 'USER_NOT_FOUND' }),
    );
  });
});
