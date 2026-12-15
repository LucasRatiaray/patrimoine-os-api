import type { JwtService } from '@nestjs/jwt';
import type { PushNotificationService } from '../notifications/services/push-notification.service';
import { ChatGateway } from './chat.gateway';
import type { ChatService } from './chat.service';
import type { ChatMessageDto } from './dto/chat.dto';
import { UserRole } from '../users/entities/user.entity';

describe('ChatGateway.broadcast', () => {
  const message: ChatMessageDto = {
    id: 'm1',
    conversationId: 'c1',
    senderId: 'owner-1',
    senderName: 'Jean Dupont',
    senderRole: UserRole.Owner,
    content: 'Le plombier passe demain à 9 h.',
    timestamp: '2026-11-08T10:00:00.000Z',
  };

  it('notifie les destinataires sur leur téléphone, sans l’expéditeur', () => {
    const push = { notifyUsers: jest.fn().mockResolvedValue(undefined) };
    const gateway = new ChatGateway(
      {} as JwtService,
      {} as ChatService,
      push as unknown as PushNotificationService,
    );

    gateway.broadcast(message, ['owner-1', 'tenant-1']);

    expect(push.notifyUsers).toHaveBeenCalledWith(['tenant-1'], {
      title: 'Nouveau message de Jean Dupont',
      body: message.content,
      data: { type: 'chat', conversationId: 'c1' },
    });
  });
});

describe('ChatGateway - connexion', () => {
  type Middleware = (client: object, next: (error?: Error) => void) => void;

  /** Joue la poignée de main avec ce jeton ; renvoie l'erreur éventuelle. */
  async function handshake(token: unknown, verifyAsync: jest.Mock) {
    const gateway = new ChatGateway(
      { verifyAsync } as unknown as JwtService,
      {} as ChatService,
      {} as PushNotificationService,
    );
    let middleware!: Middleware;
    gateway.afterInit({
      use: (registered: Middleware) => (middleware = registered),
    } as unknown as Parameters<ChatGateway['afterInit']>[0]);

    const client = {
      handshake: { auth: { token } },
      data: {},
      join: jest.fn(),
    };
    const error = await new Promise<Error | undefined>((resolve) =>
      middleware(client, resolve),
    );
    return { gateway, client, error };
  }

  it('reconnaît un jeton d’accès et rejoint la salle du compte', async () => {
    const { gateway, client, error } = await handshake(
      'jeton',
      jest.fn().mockResolvedValue({ sub: 'user-1', role: UserRole.Tenant }),
    );
    expect(error).toBeUndefined();
    expect(client.data).toEqual({
      user: { id: 'user-1', role: UserRole.Tenant },
    });

    await gateway.handleConnection(
      client as unknown as Parameters<ChatGateway['handleConnection']>[0],
    );
    expect(client.join).toHaveBeenCalledWith('user:user-1');
  });

  it.each([
    ['absent', undefined, jest.fn()],
    ['vide', '', jest.fn()],
    ['expiré', 'jeton', jest.fn().mockRejectedValue(new Error('expired'))],
    [
      'réservé à un autre usage',
      'jeton',
      jest.fn().mockResolvedValue({
        sub: 'user-1',
        role: UserRole.Tenant,
        purpose: 'magic_link',
      }),
    ],
  ])('refuse un jeton %s', async (_label, token, verifyAsync) => {
    const { client, error } = await handshake(token, verifyAsync);
    expect(error?.message).toBe('Authentification requise.');
    expect(client.data).toEqual({});
  });
});

describe('ChatGateway.onSend', () => {
  const conversationId = '3f2b8c1e-6d4a-4b7f-9c2d-1a5e8f7b6c3d';
  const user = { id: 'owner-1', role: UserRole.Owner };
  const message = { id: 'm1', senderId: 'owner-1', conversationId };

  function setup(result: unknown) {
    const send = jest.fn().mockResolvedValue(result);
    const gateway = new ChatGateway(
      {} as JwtService,
      { send } as unknown as ChatService,
      {
        notifyUsers: jest.fn().mockResolvedValue(undefined),
      } as unknown as PushNotificationService,
    );
    const emit = jest.fn();
    const to = jest.fn(() => ({ emit }));
    Object.assign(gateway, { server: { to } });
    gateway['logger'].debug = jest.fn();
    return {
      send,
      to,
      emit,
      onSend: (payload: object, data: object = { user }) =>
        gateway.onSend(
          { data } as unknown as Parameters<ChatGateway['onSend']>[0],
          payload,
        ),
    };
  }

  it('diffuse le message à tous les appareils des participants', async () => {
    const { onSend, send, to, emit } = setup({
      ok: true,
      value: { message, recipients: ['owner-1', 'user-1'] },
    });
    expect(await onSend({ conversationId, content: '  Bonjour  ' })).toEqual({
      ok: true,
      message,
    });
    expect(send).toHaveBeenCalledWith(user, conversationId, 'Bonjour');
    expect(to).toHaveBeenCalledWith(['user:owner-1', 'user:user-1']);
    expect(emit).toHaveBeenCalledWith('message:new', message);
  });

  it.each([
    ['sans session', { conversationId, content: 'Bonjour' }, {}],
    [
      'conversation invalide',
      { conversationId: 'x', content: 'Bonjour' },
      { user },
    ],
    ['message vide', { conversationId, content: '   ' }, { user }],
    [
      'message trop long',
      { conversationId, content: 'a'.repeat(2001) },
      { user },
    ],
    [
      'contenu qui n’est pas du texte',
      { conversationId, content: 42 },
      { user },
    ],
  ])('refuse : %s', async (_label, payload, data) => {
    const { onSend, send } = setup(undefined);
    expect(await onSend(payload, data)).toMatchObject({ ok: false });
    expect(send).not.toHaveBeenCalled();
  });

  it.each([
    ['CONVERSATION_CLOSED', /lecture seule/],
    ['CONVERSATION_NOT_FOUND', /introuvable/],
  ])('explique le refus %s sans rien diffuser', async (code, expected) => {
    const { onSend, to } = setup({ ok: false, error: { code } });
    expect(await onSend({ conversationId, content: 'Bonjour' })).toEqual({
      ok: false,
      error: expect.stringMatching(expected) as string,
    });
    expect(to).not.toHaveBeenCalled();
  });
});
