import { ConfigService } from '@nestjs/config';
import nodemailer from 'nodemailer';
import type { Env } from '../config/env.config';
import { MailService } from './mail.service';

describe('MailService - message de contact', () => {
  const sendMail = jest.fn();
  let service: MailService;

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
    const env: Partial<Env> = { MAIL_FROM: 'App <no-reply@example.com>' };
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
});
