import { In, LessThan, type Repository } from 'typeorm';
import { err, ok } from '../../shared/result';
import type { AuthenticatedUser } from '../auth/types/authenticated-user';
import { Lease } from '../leases/entities/lease.entity';
import type { TenantAccountResolver } from '../tenant-portal/services/tenant-account.resolver';
import { type User, UserRole } from '../users/entities/user.entity';
import { ChatService } from './chat.service';
import { ChatMessage } from './entities/chat-message.entity';
import { Conversation } from './entities/conversation.entity';

const owner: AuthenticatedUser = { id: 'owner-1', role: UserRole.Owner };
const tenant: AuthenticatedUser = { id: 'user-1', role: UserRole.Tenant };
const admin: AuthenticatedUser = { id: 'admin-1', role: UserRole.Admin };

const lease = (terminatedAt: string | null = null) =>
  Object.assign(new Lease(), {
    id: 'lease-1',
    ownerId: 'owner-1',
    tenantId: 'ten-1',
    propertyId: 'prop-1',
    terminatedAt,
  });

const conversation = (
  id: string,
  fields: Partial<Record<keyof Conversation, unknown>> = {},
) =>
  Object.assign(new Conversation(), {
    id,
    ownerId: 'owner-1',
    leaseId: 'lease-1',
    tenantId: 'ten-1',
    propertyId: 'prop-1',
    lastMessageAt: null,
    lease: lease(),
    property: { name: 'T2 Lyon' },
    owner: { firstName: 'Jean', lastName: 'Dupont' },
    tenant: {
      firstName: 'Alice',
      lastName: 'Martin',
      email: 'alice@example.com',
    },
    ...fields,
  });

const message = (id: string, conversationId: string, createdAt: string) =>
  Object.assign(new ChatMessage(), {
    id,
    conversationId,
    senderId: 'owner-1',
    senderName: 'Jean Dupont',
    senderRole: UserRole.Owner,
    content: `Message ${id}`,
    createdAt: new Date(createdAt),
  });

function setup({
  found = [conversation('c1')],
  account = { tenants: [{ id: 'ten-1' }] },
  activeLeases = [],
  unread = [],
  messages = [],
}: {
  found?: Conversation[];
  account?: { tenants: { id: string }[] } | null;
  activeLeases?: Lease[];
  unread?: { id: string; count: number }[];
  messages?: ChatMessage[];
} = {}) {
  const insert = {
    insert: jest.fn().mockReturnThis(),
    values: jest.fn().mockReturnThis(),
    orIgnore: jest.fn().mockReturnThis(),
    execute: jest.fn().mockResolvedValue(undefined),
  };
  const conversations = {
    find: jest.fn().mockResolvedValue(found),
    findOne: jest.fn().mockResolvedValue(found[0] ?? null),
    findOneOrFail: jest.fn().mockResolvedValue(found[0]),
    update: jest.fn().mockResolvedValue(undefined),
    createQueryBuilder: jest.fn(() => insert),
  };
  const unreadQuery = {
    innerJoin: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(),
    addSelect: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    groupBy: jest.fn().mockReturnThis(),
    getRawMany: jest.fn().mockResolvedValue(unread),
  };
  const messageRepository = {
    find: jest.fn().mockResolvedValue(messages),
    findBy: jest.fn().mockResolvedValue(messages),
    query: jest.fn().mockResolvedValue(messages.map(({ id }) => ({ id }))),
    create: jest.fn((fields: object) => fields),
    save: jest.fn((fields: object) =>
      Promise.resolve(
        Object.assign(new ChatMessage(), fields, {
          id: 'm-new',
          createdAt: new Date('2026-12-01T10:00:00Z'),
        }),
      ),
    ),
    createQueryBuilder: jest.fn(() => unreadQuery),
  };
  const users = {
    findOneOrFail: jest
      .fn()
      .mockResolvedValue({ id: 'owner-1', firstName: 'Jean', lastName: 'D' }),
    find: jest.fn().mockResolvedValue([{ id: 'user-1' }]),
  };
  const service = new ChatService(
    conversations as unknown as Repository<Conversation>,
    messageRepository as unknown as Repository<ChatMessage>,
    {
      find: jest.fn().mockResolvedValue(activeLeases),
    } as unknown as Repository<Lease>,
    users as unknown as Repository<User>,
    {
      resolve: jest.fn().mockResolvedValue(account),
    } as unknown as TenantAccountResolver,
  );
  return {
    service,
    conversations,
    insert,
    unreadQuery,
    messages: messageRepository,
    users,
  };
}

describe('ChatService.list', () => {
  it('ouvre une conversation pour chaque bail en cours', async () => {
    const { service, insert } = setup({ activeLeases: [lease()] });
    await service.list(owner);
    expect(insert.values).toHaveBeenCalledWith([
      {
        ownerId: 'owner-1',
        leaseId: 'lease-1',
        tenantId: 'ten-1',
        propertyId: 'prop-1',
      },
    ]);
    // Deux consultations simultanées ne créent pas de doublon.
    expect(insert.orIgnore).toHaveBeenCalled();
  });

  it('trie par dernier message et compte les non lus', async () => {
    const { service } = setup({
      found: [conversation('c1'), conversation('c2')],
      unread: [{ id: 'c2', count: 3 }],
      messages: [
        message('m1', 'c1', '2026-12-01T09:00:00Z'),
        message('m2', 'c2', '2026-12-02T09:00:00Z'),
      ],
    });
    const list = await service.list(owner);
    expect(list.map((c) => [c.id, c.unreadCount])).toEqual([
      ['c2', 3],
      ['c1', 0],
    ]);
    expect(list[0].lastMessage?.content).toBe('Message m2');
  });

  it('nomme l’interlocuteur selon le côté de l’utilisateur', async () => {
    const { service } = setup();
    expect((await service.list(owner))[0].counterpartName).toBe('Alice Martin');
    expect((await service.list(tenant))[0].counterpartName).toBe('Jean Dupont');
  });

  it('masque un bail terminé sans message, garde celui qui en a', async () => {
    const ended = lease('2026-10-31');
    const { service } = setup({
      found: [
        conversation('vide', { lease: ended }),
        conversation('lue', { lease: ended, lastMessageAt: new Date() }),
      ],
    });
    const list = await service.list(owner);
    expect(list.map((c) => [c.id, c.active])).toEqual([['lue', false]]);
  });

  it.each([
    ['un administrateur', admin, undefined],
    ['un compte sans fiche locataire', tenant, null],
  ])('ne montre rien à %s', async (_label, user, account) => {
    const { service, conversations } = setup({ account });
    expect(await service.list(user)).toEqual([]);
    expect(await service.unreadCount(user)).toEqual({
      conversations: 0,
      messages: 0,
    });
    expect(conversations.find).not.toHaveBeenCalled();
  });
});

describe('ChatService.unreadCount', () => {
  it('additionne les messages non lus des conversations', async () => {
    const { service, unreadQuery } = setup({
      found: [conversation('c1'), conversation('c2')],
      unread: [
        { id: 'c1', count: 2 },
        { id: 'c2', count: 1 },
      ],
    });
    expect(await service.unreadCount(tenant)).toEqual({
      conversations: 2,
      messages: 3,
    });
    // Ses propres messages ne comptent pas.
    expect(unreadQuery.andWhere).toHaveBeenCalledWith(
      'm.sender_role <> :myRole',
      { myRole: UserRole.Tenant },
    );
  });
});

describe('ChatService.history', () => {
  it('rend la page la plus récente dans l’ordre de lecture', async () => {
    const { service, messages } = setup({
      messages: [
        message('m2', 'c1', '2026-12-02T09:00:00Z'),
        message('m1', 'c1', '2026-12-01T09:00:00Z'),
      ],
    });
    const result = await service.history(
      owner,
      'c1',
      '2026-12-03T00:00:00Z',
      20,
    );
    expect(result.ok && result.value.map((m) => m.id)).toEqual(['m1', 'm2']);
    expect(messages.find).toHaveBeenCalledWith({
      where: {
        conversationId: 'c1',
        createdAt: LessThan(new Date('2026-12-03T00:00:00Z')),
      },
      order: { createdAt: 'DESC' },
      take: 20,
    });
  });

  it('cherche la conversation parmi celles de l’utilisateur', async () => {
    const { service, conversations, messages } = setup({ found: [] });
    expect(await service.history(tenant, 'c9')).toEqual(
      err({ code: 'CONVERSATION_NOT_FOUND' }),
    );
    expect(conversations.findOne).toHaveBeenCalledWith(
      expect.objectContaining({ where: { tenantId: In(['ten-1']), id: 'c9' } }),
    );
    expect(messages.find).not.toHaveBeenCalled();
  });
});

describe('ChatService.send', () => {
  it('enregistre le message, marque la lecture et liste les destinataires', async () => {
    const { service, conversations } = setup();
    const result = await service.send(owner, 'c1', 'Bonjour');

    expect(result).toMatchObject({
      ok: true,
      value: {
        message: { id: 'm-new', content: 'Bonjour', senderName: 'Jean D' },
        recipients: ['owner-1', 'user-1'],
      },
    });
    const readAt = new Date('2026-12-01T10:00:00Z');
    expect(conversations.update).toHaveBeenCalledWith('c1', {
      lastMessageAt: readAt,
      ownerLastReadAt: readAt,
    });
  });

  it('refuse d’écrire quand le bail est terminé', async () => {
    const { service, messages } = setup({
      found: [conversation('c1', { lease: lease('2026-10-31') })],
    });
    expect(await service.send(owner, 'c1', 'Bonjour')).toEqual(
      err({ code: 'CONVERSATION_CLOSED' }),
    );
    expect(messages.save).not.toHaveBeenCalled();
  });

  it('refuse d’écrire dans la conversation d’un autre', async () => {
    const { service, messages } = setup({ found: [] });
    expect(await service.send(owner, 'c9', 'Bonjour')).toEqual(
      err({ code: 'CONVERSATION_NOT_FOUND' }),
    );
    expect(messages.save).not.toHaveBeenCalled();
  });
});

describe('ChatService.markRead', () => {
  it.each([
    ['ownerLastReadAt', owner],
    ['tenantLastReadAt', tenant],
  ])('ne met à jour que %s', async (column, user) => {
    const { service, conversations } = setup();
    expect(await service.markRead(user, 'c1')).toEqual(ok(undefined));
    expect(conversations.update).toHaveBeenCalledWith('c1', {
      [column]: expect.any(Date) as Date,
    });
  });

  it('refuse une conversation introuvable', async () => {
    const { service, conversations } = setup({ found: [] });
    expect(await service.markRead(owner, 'c9')).toEqual(
      err({ code: 'CONVERSATION_NOT_FOUND' }),
    );
    expect(conversations.update).not.toHaveBeenCalled();
  });
});

describe('ChatService.participants', () => {
  it('charge la fiche locataire si elle manque', async () => {
    const { service, conversations, users } = setup();
    const bare = conversation('c1', { tenant: undefined });
    expect(await service.participants(bare)).toEqual(['owner-1', 'user-1']);
    expect(conversations.findOneOrFail).toHaveBeenCalled();
    // Seul un compte à l'e-mail vérifié reçoit les messages.
    expect(users.find).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          email: 'alice@example.com',
          role: UserRole.Tenant,
          emailVerifiedAt: expect.anything() as unknown,
        }) as unknown,
      }),
    );
  });
});
