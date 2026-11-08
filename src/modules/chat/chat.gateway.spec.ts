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
