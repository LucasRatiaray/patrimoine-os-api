import { ConfigService } from '@nestjs/config';
import nodemailer from 'nodemailer';
import type { Env } from '../config/env.config';
import { MailService } from './mail.service';

describe('MailService', () => {
  const sendMail = jest.fn();
  let service: MailService;

  /** Dernier e-mail remis au transport. */
  const sent = () =>
    (
      sendMail.mock.calls as [[{ to: string; subject: string; html: string }]]
    )[0][0];

  const contact = {
    name: 'Alice <b>Martin</b>',
    email: 'alice@example.com',
    subject: 'Support technique',
    message: 'Bonjour,\n<img src=x onerror=alert(1)>',
  };

  beforeEach(() => {
    sendMail.mockReset().mockResolvedValue(undefined);
    jest
      .spyOn(nodemailer, 'createTransport')
      .mockReturnValue({ sendMail } as never);
    const env: Partial<Env> = {
      MAIL_FROM: 'App <no-reply@example.com>',
      FRONTEND_URL: 'https://app.example.com',
    };
    service = new MailService({
      get: (key: keyof Env) => env[key],
    } as unknown as ConfigService<Env, true>);
    service['logger'].log = jest.fn();
    service['logger'].error = jest.fn();
  });

  afterEach(() => jest.restoreAllMocks());

  it('garde l’expéditeur du service et répond à l’auteur du message', async () => {
    await expect(
      service.sendContactMessageEmail('equipe@example.com', contact),
    ).resolves.toBe(true);

    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        from: 'App <no-reply@example.com>',
        to: 'equipe@example.com',
        replyTo: 'alice@example.com',
        subject: 'Contact - Support technique',
      }),
    );
  });

  it('n’interprète pas le HTML saisi par le visiteur', async () => {
    await service.sendContactMessageEmail('equipe@example.com', contact);

    const [[{ html }]] = sendMail.mock.calls as [[{ html: string }]];
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).toContain('Alice &lt;b&gt;Martin&lt;/b&gt;');
    expect(html).not.toContain('<img');
  });

  it('signale un échec d’envoi', async () => {
    sendMail.mockRejectedValue(new Error('SMTP indisponible'));
    await expect(
      service.sendContactMessageEmail('equipe@example.com', contact),
    ).resolves.toBe(false);
  });

  const hostileName = '<a href="https://pirate.example">Cliquez ici</a>';

  // Chacun peut s'inscrire avec l'adresse d'un autre : le prénom ne doit pas
  // permettre d'écrire dans un e-mail envoyé au nom du service.
  it.each([
    [
      'vérification',
      () =>
        service.sendVerificationEmail('a@example.com', hostileName, 'jeton'),
    ],
    [
      'réinitialisation',
      () =>
        service.sendPasswordResetEmail('a@example.com', hostileName, 'jeton'),
    ],
    [
      'lien magique',
      () => service.sendMagicLinkEmail('a@example.com', hostileName, 'jeton'),
    ],
    [
      'suppression du compte',
      () =>
        service.sendAccountDeletionEmail('a@example.com', hostileName, 'jeton'),
    ],
  ])('n’interprète pas le prénom comme du HTML (%s)', async (_name, send) => {
    await expect(send()).resolves.toBe(true);
    expect(sent().html).not.toContain('<a href="https://pirate.example">');
    expect(sent().html).toContain('&lt;a href=');
  });

  it.each([
    [
      '/verify-email?token=jeton&email=a%2Bb%40example.com',
      () => service.sendVerificationEmail('a+b@example.com', 'Ada', 'jeton'),
    ],
    [
      '/reset-password?token=jeton&email=a%2Bb%40example.com',
      () => service.sendPasswordResetEmail('a+b@example.com', 'Ada', 'jeton'),
    ],
    [
      '/magic-link?token=jeton&email=a%2Bb%40example.com',
      () => service.sendMagicLinkEmail('a+b@example.com', 'Ada', 'jeton'),
    ],
    [
      '/delete-account?token=jeton',
      () => service.sendAccountDeletionEmail('a+b@example.com', 'Ada', 'jeton'),
    ],
  ])('envoie le lien %s', async (path, send) => {
    await send();
    expect(sent().to).toBe('a+b@example.com');
    expect(sent().html).toContain(`href="https://app.example.com${path}"`);

    sendMail.mockRejectedValue(new Error('SMTP indisponible'));
    await expect(send()).resolves.toBe(false);
  });

  it('distingue le rappel de loyer de la mise en demeure', async () => {
    const reminder = {
      tenantFirstName: 'Alice',
      propertyName: 'T2 Lyon',
      period: 'novembre 2026',
      amount: 630,
      dueDate: '2026-11-05',
      formalNotice: false,
    };
    await service.sendRentReminderEmail('a@example.com', reminder);
    expect(sent().subject).toContain('Rappel de loyer impayé');
    expect(sent().html).not.toContain('mettons en demeure');

    sendMail.mockClear();
    await service.sendRentReminderEmail('a@example.com', {
      ...reminder,
      formalNotice: true,
    });
    expect(sent().subject).toContain('Mise en demeure de payer');
    expect(sent().html).toContain('mettons en demeure');
  });

  it.each([
    ['critique', true],
    ['haute', true],
    ['basse', false],
  ])('signale un incident d’urgence %s', async (urgency, urgent) => {
    await service.sendNewIncidentEmail('a@example.com', {
      ownerFirstName: 'Jean',
      tenantName: 'Alice Martin',
      propertyName: 'T2 Lyon',
      title: 'Fuite',
      category: 'plomberie',
      urgency,
      description: '<script>alert(1)</script>',
    });
    expect(sent().subject.startsWith('[Urgent] ')).toBe(urgent);
    expect(sent().html).not.toContain('<script>');
  });

  it('annonce au candidat la décision prise sur son dossier', async () => {
    const decision = { applicantFirstName: 'Léa', propertyName: 'T2 Lyon' };
    await service.sendApplicationDecisionEmail('a@example.com', {
      ...decision,
      accepted: true,
    });
    expect(sent().html).toContain('Votre dossier a été retenu');

    sendMail.mockClear();
    await service.sendApplicationDecisionEmail('a@example.com', {
      ...decision,
      accepted: false,
    });
    expect(sent().html).toContain('vos justificatifs ont été supprimés');
  });
});
