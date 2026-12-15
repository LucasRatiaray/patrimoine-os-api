import type { HttpException } from '@nestjs/common';
import { err, ok } from '../../shared/result';
import type { AuthenticatedUser } from '../auth/types/authenticated-user';
import { UserRole } from '../users/entities/user.entity';
import { ChatController } from './chat.controller';
import type { ChatGateway } from './chat.gateway';
import type { ChatService } from './chat.service';

const owner: AuthenticatedUser = { id: 'owner-1', role: UserRole.Owner };

function setup(result: unknown) {
  const chat = {
    history: jest.fn().mockResolvedValue(result),
    send: jest.fn().mockResolvedValue(result),
    markRead: jest.fn().mockResolvedValue(result),
  };
  const broadcast = jest.fn();
  return {
    chat,
    broadcast,
    controller: new ChatController(
      chat as unknown as ChatService,
      { broadcast } as unknown as ChatGateway,
    ),
  };
}

const statusOf = (promise: Promise<unknown>) =>
  promise.then(
    () => 'aucune erreur',
    (error: HttpException) => error.getStatus(),
  );

describe('ChatController', () => {
  it('pousse aussi en temps réel un message envoyé par HTTP', async () => {
    const message = { id: 'm1' };
    const recipients = ['owner-1', 'user-1'];
    const { controller, broadcast } = setup(ok({ message, recipients }));
    expect(await controller.send(owner, 'c1', { content: 'Bonjour' })).toBe(
      message,
    );
    expect(broadcast).toHaveBeenCalledWith(message, recipients);
  });

  it('transmet la pagination de l’historique', async () => {
    const { controller, chat } = setup(ok([]));
    const before = '2026-12-01T00:00:00Z';
    expect(
      await controller.history(owner, 'c1', { before, limit: 20 }),
    ).toEqual([]);
    expect(chat.history).toHaveBeenCalledWith(owner, 'c1', before, 20);
  });

  it('refuse d’écrire dans une conversation close', async () => {
    const { controller, broadcast } = setup(
      err({ code: 'CONVERSATION_CLOSED' }),
    );
    expect(
      await statusOf(controller.send(owner, 'c1', { content: 'Bonjour' })),
    ).toBe(409);
    expect(broadcast).not.toHaveBeenCalled();
  });

  it('répond 404 pour une conversation introuvable', async () => {
    const { controller } = setup(err({ code: 'CONVERSATION_NOT_FOUND' }));
    expect(await statusOf(controller.history(owner, 'c9', {}))).toBe(404);
    expect(await statusOf(controller.read(owner, 'c9'))).toBe(404);
    expect(
      await statusOf(controller.send(owner, 'c9', { content: 'Bonjour' })),
    ).toBe(404);
  });
});
