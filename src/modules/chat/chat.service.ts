import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  Brackets,
  In,
  IsNull,
  LessThan,
  Not,
  Repository,
  type FindOptionsWhere,
} from 'typeorm';
import { err, ok, type Result } from '../../shared/result';
import type { AuthenticatedUser } from '../auth/types/authenticated-user';
import { Lease } from '../leases/entities/lease.entity';
import { TenantAccountResolver } from '../tenant-portal/services/tenant-account.resolver';
import { User, UserRole } from '../users/entities/user.entity';
import {
  ChatMessageDto,
  type ConversationDto,
  type UnreadCountDto,
} from './dto/chat.dto';
import { ChatMessage } from './entities/chat-message.entity';
import { Conversation } from './entities/conversation.entity';

export type ConversationNotFound = { code: 'CONVERSATION_NOT_FOUND' };
export type SendMessageError =
  ConversationNotFound | { code: 'CONVERSATION_CLOSED' };

/** Côté de l'utilisateur dans une conversation. */
type Side = 'owner' | 'tenant';

type Scope = {
  side: Side;
  where: FindOptionsWhere<Conversation>;
  /** Fiches locataire du compte (côté locataire). */
  tenantIds: string[];
};

const DEFAULT_PAGE = 50;

/**
 * Messagerie propriétaire ↔ locataire : une conversation par bail. Le
 * propriétaire voit celles de ses baux, le locataire celles des baux de ses
 * fiches (reliées à son compte par l'e-mail).
 */
@Injectable()
export class ChatService {
  constructor(
    @InjectRepository(Conversation)
    private readonly conversations: Repository<Conversation>,
    @InjectRepository(ChatMessage)
    private readonly messages: Repository<ChatMessage>,
    @InjectRepository(Lease)
    private readonly leases: Repository<Lease>,
    @InjectRepository(User)
    private readonly users: Repository<User>,
    private readonly accounts: TenantAccountResolver,
  ) {}

  async list(user: AuthenticatedUser): Promise<ConversationDto[]> {
    const scope = await this.scopeFor(user);
    if (scope === null) return [];
    await this.openForActiveLeases(user, scope);

    const conversations = await this.conversations.find({
      where: scope.where,
      relations: { lease: true, property: true, tenant: true, owner: true },
      withDeleted: true,
    });
    // Un bail terminé sans message n'a pas d'intérêt dans la liste.
    const visible = conversations.filter(
      (c) => c.lease?.isActive() || c.lastMessageAt !== null,
    );
    if (visible.length === 0) return [];

    const [unread, last] = await Promise.all([
      this.unreadByConversation(visible, scope.side),
      this.lastMessages(visible.map((c) => c.id)),
    ]);

    return visible
      .map((c) =>
        this.toDto(c, scope.side, unread.get(c.id) ?? 0, last.get(c.id)),
      )
      .sort((a, b) =>
        (b.lastMessage?.timestamp ?? '').localeCompare(
          a.lastMessage?.timestamp ?? '',
        ),
      );
  }

  async unreadCount(user: AuthenticatedUser): Promise<UnreadCountDto> {
    const scope = await this.scopeFor(user);
    if (scope === null) return { conversations: 0, messages: 0 };
    const conversations = await this.conversations.find({ where: scope.where });
    const unread = await this.unreadByConversation(conversations, scope.side);
    const counts = [...unread.values()].filter((n) => n > 0);
    return {
      conversations: counts.length,
      messages: counts.reduce((sum, n) => sum + n, 0),
    };
  }

  async history(
    user: AuthenticatedUser,
    conversationId: string,
    before?: string,
    limit = DEFAULT_PAGE,
  ): Promise<Result<ChatMessageDto[], ConversationNotFound>> {
    const found = await this.find(user, conversationId);
    if (!found.ok) return found;

    const page = await this.messages.find({
      where: {
        conversationId,
        ...(before ? { createdAt: LessThan(new Date(before)) } : {}),
      },
      order: { createdAt: 'DESC' },
      take: limit,
    });
    return ok(page.reverse().map((m) => ChatMessageDto.fromEntity(m)));
  }

  /** Enregistre le message ; renvoie aussi les comptes à prévenir en temps réel. */
  async send(
    user: AuthenticatedUser,
    conversationId: string,
    content: string,
  ): Promise<
    Result<{ message: ChatMessageDto; recipients: string[] }, SendMessageError>
  > {
    const found = await this.find(user, conversationId);
    if (!found.ok) return found;
    const { conversation, side } = found.value;
    if (!conversation.lease?.isActive()) {
      return err({ code: 'CONVERSATION_CLOSED' });
    }

    const author = await this.users.findOneOrFail({ where: { id: user.id } });
    const message = await this.messages.save(
      this.messages.create({
        conversationId,
        senderId: author.id,
        senderName: `${author.firstName} ${author.lastName}`,
        senderRole: user.role,
        content,
      }),
    );
    // Écrire, c'est avoir lu ce qui précède.
    await this.conversations.update(conversationId, {
      lastMessageAt: message.createdAt,
      [side === 'owner' ? 'ownerLastReadAt' : 'tenantLastReadAt']:
        message.createdAt,
    });

    return ok({
      message: ChatMessageDto.fromEntity(message),
      recipients: await this.participants(conversation),
    });
  }

  async markRead(
    user: AuthenticatedUser,
    conversationId: string,
  ): Promise<Result<void, ConversationNotFound>> {
    const found = await this.find(user, conversationId);
    if (!found.ok) return found;
    await this.conversations.update(conversationId, {
      [found.value.side === 'owner' ? 'ownerLastReadAt' : 'tenantLastReadAt']:
        new Date(),
    });
    return ok(undefined);
  }

  /** Comptes à joindre : le propriétaire et le(s) compte(s) locataire relié(s). */
  async participants(conversation: Conversation): Promise<string[]> {
    const tenant =
      conversation.tenant ??
      (await this.conversations
        .findOneOrFail({
          where: { id: conversation.id },
          relations: { tenant: true },
          withDeleted: true,
        })
        .then((c) => c.tenant));
    const tenantUsers = tenant
      ? await this.users.find({
          where: {
            email: tenant.email,
            role: UserRole.Tenant,
            emailVerifiedAt: Not(IsNull()),
          },
          select: { id: true },
        })
      : [];
    return [conversation.ownerId, ...tenantUsers.map((u) => u.id)];
  }

  // --- interne ---

  private async scopeFor(user: AuthenticatedUser): Promise<Scope | null> {
    if (user.role === UserRole.Owner) {
      return { side: 'owner', where: { ownerId: user.id }, tenantIds: [] };
    }
    if (user.role === UserRole.Tenant) {
      const account = await this.accounts.resolve(user.id);
      const tenantIds = account?.tenants.map((t) => t.id) ?? [];
      return tenantIds.length === 0
        ? null
        : { side: 'tenant', where: { tenantId: In(tenantIds) }, tenantIds };
    }
    return null;
  }

  private async find(
    user: AuthenticatedUser,
    conversationId: string,
  ): Promise<
    Result<{ conversation: Conversation; side: Side }, ConversationNotFound>
  > {
    const scope = await this.scopeFor(user);
    const conversation =
      scope === null
        ? null
        : await this.conversations.findOne({
            where: { ...scope.where, id: conversationId },
            relations: { lease: true, tenant: true },
            withDeleted: true,
          });
    return conversation === null || scope === null
      ? err({ code: 'CONVERSATION_NOT_FOUND' })
      : ok({ conversation, side: scope.side });
  }

  /** Chaque bail en cours a sa conversation, créée à la première consultation. */
  private async openForActiveLeases(
    user: AuthenticatedUser,
    scope: Scope,
  ): Promise<void> {
    const leases = await this.leases.find({
      where: {
        terminatedAt: IsNull(),
        ...(scope.side === 'owner'
          ? { ownerId: user.id }
          : { tenantId: In(scope.tenantIds) }),
      },
    });
    if (leases.length === 0) return;

    await this.conversations
      .createQueryBuilder()
      .insert()
      .values(
        leases.map((lease) => ({
          ownerId: lease.ownerId,
          leaseId: lease.id,
          tenantId: lease.tenantId,
          propertyId: lease.propertyId,
        })),
      )
      .orIgnore()
      .execute();
  }

  /** Messages de l'autre partie postérieurs à la dernière lecture. */
  private async unreadByConversation(
    conversations: Conversation[],
    side: Side,
  ): Promise<Map<string, number>> {
    if (conversations.length === 0) return new Map();
    const myRole = side === 'owner' ? UserRole.Owner : UserRole.Tenant;
    const readColumn =
      side === 'owner' ? 'owner_last_read_at' : 'tenant_last_read_at';

    const rows = await this.messages
      .createQueryBuilder('m')
      .innerJoin(Conversation, 'c', 'c.id = m.conversation_id')
      .select('m.conversation_id', 'id')
      .addSelect('COUNT(*)::int', 'count')
      .where('m.conversation_id IN (:...ids)', {
        ids: conversations.map((c) => c.id),
      })
      .andWhere('m.sender_role <> :myRole', { myRole })
      .andWhere(
        new Brackets((qb) =>
          qb
            .where(`c.${readColumn} IS NULL`)
            .orWhere(`m.created_at > c.${readColumn}`),
        ),
      )
      .groupBy('m.conversation_id')
      .getRawMany<{ id: string; count: number }>();

    return new Map(rows.map((r) => [r.id, r.count]));
  }

  private async lastMessages(ids: string[]): Promise<Map<string, ChatMessage>> {
    const latest = await this.messages.query<{ id: string }[]>(
      `SELECT DISTINCT ON (conversation_id) id FROM chat_messages
       WHERE conversation_id = ANY($1) ORDER BY conversation_id, created_at DESC`,
      [ids],
    );
    if (latest.length === 0) return new Map();
    const rows = await this.messages.findBy({
      id: In(latest.map((r) => r.id)),
    });
    return new Map(rows.map((m) => [m.conversationId, m]));
  }

  private toDto(
    c: Conversation,
    side: Side,
    unreadCount: number,
    last: ChatMessage | undefined,
  ): ConversationDto {
    const tenantName = c.tenant
      ? `${c.tenant.firstName} ${c.tenant.lastName}`
      : '';
    const ownerName = c.owner ? `${c.owner.firstName} ${c.owner.lastName}` : '';
    return {
      id: c.id,
      leaseId: c.leaseId,
      active: c.lease?.isActive() ?? false,
      propertyId: c.propertyId,
      propertyName: c.property?.name ?? '',
      tenantId: c.tenantId,
      tenantName,
      ownerName,
      counterpartName: side === 'owner' ? tenantName : ownerName,
      unreadCount,
      lastMessage: last ? ChatMessageDto.fromEntity(last) : undefined,
    };
  }
}
