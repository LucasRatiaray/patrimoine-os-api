import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import type { Server } from 'node:http';
import request from 'supertest';
import { MailService } from '../../core/mail/mail.service';
import { ContactController } from './contact.controller';
import { SendContactMessageUseCase } from './use-cases/send-contact-message.use-case';

const body = {
  name: 'Alice Martin',
  email: 'alice@example.com',
  subject: 'rgpd',
  message: 'Je souhaite obtenir une copie de mes données.',
};

describe('POST /contact', () => {
  let app: INestApplication<Server>;
  let recipient: string | undefined;
  const mail = { sendContactMessageEmail: jest.fn() };

  beforeEach(async () => {
    recipient = 'equipe@example.com';
    mail.sendContactMessageEmail.mockReset().mockResolvedValue(true);
    const module = await Test.createTestingModule({
      imports: [ThrottlerModule.forRoot([{ ttl: 60_000, limit: 100 }])],
      controllers: [ContactController],
      providers: [
        SendContactMessageUseCase,
        { provide: ConfigService, useValue: { get: () => recipient } },
        { provide: MailService, useValue: mail },
        { provide: APP_GUARD, useClass: ThrottlerGuard },
      ],
    }).compile();
    app = module.createNestApplication({ logger: false });
    // Mêmes options que main.ts.
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
  });

  afterEach(() => app.close());

  const post = (payload: object) =>
    request(app.getHttpServer()).post('/contact').send(payload);

  it('transmet le message, sans les espaces superflus, à l’adresse configurée', async () => {
    await post({ ...body, name: '  Alice Martin ' }).expect(204);

    expect(mail.sendContactMessageEmail).toHaveBeenCalledWith(
      'equipe@example.com',
      {
        name: 'Alice Martin',
        email: 'alice@example.com',
        subject: 'Exercice des droits RGPD',
        message: 'Je souhaite obtenir une copie de mes données.',
      },
    );
  });

  it.each([
    ['un nom vide', { name: '   ' }, 'nom'],
    ['une adresse invalide', { email: 'alice' }, 'adresse e-mail valide'],
    ['un objet inconnu', { subject: 'constructor' }, 'objet'],
    ['un message trop court', { message: 'Bonjour' }, '10 et 5000'],
    ['un message trop long', { message: 'a'.repeat(5001) }, '10 et 5000'],
    ['un destinataire imposé', { to: 'autre@example.com' }, 'to'],
  ])('refuse %s', async (_cas, patch, attendu) => {
    const response = await post({ ...body, ...patch }).expect(400);

    const { message } = response.body as { message: string[] };
    expect(message.join(' ')).toContain(attendu);
    expect(mail.sendContactMessageEmail).not.toHaveBeenCalled();
  });

  it('n’annonce pas un succès quand l’e-mail ne part pas', async () => {
    mail.sendContactMessageEmail.mockResolvedValue(false);
    await post(body).expect(503);
  });

  it('n’annonce pas un succès quand aucune adresse n’est configurée', async () => {
    recipient = undefined;
    await post(body).expect(503);
    expect(mail.sendContactMessageEmail).not.toHaveBeenCalled();
  });

  it('limite à 5 messages par heure et par adresse IP', async () => {
    for (let i = 0; i < 5; i++) await post(body).expect(204);
    await post(body).expect(429);
    expect(mail.sendContactMessageEmail).toHaveBeenCalledTimes(5);
  });
});
