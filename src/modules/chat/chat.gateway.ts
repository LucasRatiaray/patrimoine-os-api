import { Logger } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '../../shared/decorators/public.decorator';
import { JwtService } from '@nestjs/jwt';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { DefaultEventsMap, Namespace, Socket } from 'socket.io';
import type { AuthenticatedUser } from '../auth/types/authenticated-user';
import { isAccessTokenPayload } from '../auth/types/access-token-payload';
import { PushNotificationService } from '../notifications/services/push-notification.service';
import { ChatService } from './chat.service';
import type { ChatMessageDto } from './dto/chat.dto';
import { MAX_MESSAGE_LENGTH } from './entities/chat-message.entity';

type SendPayload = { conversationId?: unknown; content?: unknown };
type Ack = { ok: true; message: ChatMessageDto } | { ok: false; error: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type ChatSocket = Socket<
  DefaultEventsMap,
  DefaultEventsMap,
  DefaultEventsMap,
  { user?: AuthenticatedUser }
>;

/** Salle Socket.IO d'un compte : tous ses onglets et appareils connectés. */
export const userRoom = (userId: string) => `user:${userId}`;

/**
 * Temps réel de la messagerie (Socket.IO, espace `/chat`). Le client
 * s'authentifie avec son jeton d'accès (`auth.token` à la connexion) ; il
 * reçoit `message:new` pour chaque message de ses conversations et peut
 * envoyer avec `message:send`. Les mêmes règles que l'API REST s'appliquent.
 */
// Les guards globaux sont faits pour HTTP : la passerelle authentifie elle-même
// chaque connexion (middleware de poignée de main) et la refuse sinon.
@Public()
@SkipThrottle()
@WebSocketGateway({ namespace: '/chat' })
export class ChatGateway implements OnGatewayInit, OnGatewayConnection {
  private readonly logger = new Logger(ChatGateway.name);

  @WebSocketServer()
  private readonly server!: Namespace;

  constructor(
    private readonly jwt: JwtService,
    private readonly chat: ChatService,
    private readonly push: PushNotificationService,
  ) {}

  /**
   * Vérifie le jeton pendant la poignée de main : sans jeton valide, la
   * connexion n'est jamais établie (le client reçoit `connect_error`).
   */
  afterInit(namespace: Namespace): void {
    namespace.use((client: ChatSocket, next) => {
      const token: unknown = (client.handshake.auth as { token?: unknown })
        ?.token;
      if (typeof token !== 'string' || token === '') {
        next(new Error('Authentification requise.'));
        return;
      }
      this.jwt
        .verifyAsync<object>(token)
        .then((payload) => {
          if (!isAccessTokenPayload(payload)) {
            next(new Error('Authentification requise.'));
            return;
          }
          client.data.user = { id: payload.sub, role: payload.role };
          next();
        })
        .catch(() => next(new Error('Authentification requise.')));
    });
  }

  async handleConnection(client: ChatSocket): Promise<void> {
    const user = client.data.user;
    if (user) {
      await client.join(userRoom(user.id));
    }
  }

  @SubscribeMessage('message:send')
  async onSend(
    @ConnectedSocket() client: ChatSocket,
    @MessageBody() payload: SendPayload,
  ): Promise<Ack> {
    const user = client.data.user;
    if (!user) return { ok: false, error: 'Authentification requise.' };

    const conversationId = payload?.conversationId;
    const content =
      typeof payload?.content === 'string' ? payload.content.trim() : '';
    if (typeof conversationId !== 'string' || !UUID.test(conversationId)) {
      return { ok: false, error: 'Conversation invalide.' };
    }
    if (content.length === 0 || content.length > MAX_MESSAGE_LENGTH) {
      return {
        ok: false,
        error: `Le message doit faire entre 1 et ${MAX_MESSAGE_LENGTH} caractères.`,
      };
    }

    const result = await this.chat.send(user, conversationId, content);
    if (!result.ok) {
      return {
        ok: false,
        error:
          result.error.code === 'CONVERSATION_CLOSED'
            ? 'Le bail est terminé : la conversation est en lecture seule.'
            : 'Conversation introuvable.',
      };
    }
    this.broadcast(result.value.message, result.value.recipients);
    return { ok: true, message: result.value.message };
  }

  /** Pousse le message à tous les comptes de la conversation (expéditeur compris). */
  broadcast(message: ChatMessageDto, recipients: string[]): void {
    // Notification sur le téléphone des destinataires (pas de l'expéditeur),
    // y compris application fermée. Best-effort, sans attendre.
    void this.push.notifyUsers(
      recipients.filter((id) => id !== message.senderId),
      {
        title: `Nouveau message de ${message.senderName}`,
        body: message.content,
        data: { type: 'chat', conversationId: message.conversationId },
      },
    );

    if (!this.server) return;
    this.server.to(recipients.map(userRoom)).emit('message:new', message);
    this.logger.debug(
      `Message ${message.id} pushed to ${recipients.length} account(s)`,
    );
  }
}
