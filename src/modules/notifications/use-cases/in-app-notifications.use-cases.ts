import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import {
  NotificationDto,
  type NotificationListDto,
} from '../dto/notification.dto';
import { Notification } from '../entities/notification.entity';

/** Notifications de la cloche : chaque compte ne voit que les siennes. */
@Injectable()
export class InAppNotificationsUseCases {
  constructor(
    @InjectRepository(Notification)
    private readonly notifications: Repository<Notification>,
  ) {}

  async list(
    userId: string,
    limit: number,
    unreadOnly: boolean,
  ): Promise<NotificationListDto> {
    const [items, unreadCount] = await Promise.all([
      this.notifications.find({
        where: unreadOnly ? { userId, readAt: IsNull() } : { userId },
        order: { createdAt: 'DESC', id: 'ASC' },
        take: limit,
      }),
      this.unreadCount(userId),
    ]);
    return {
      items: items.map((n) => NotificationDto.fromEntity(n)),
      unreadCount,
    };
  }

  unreadCount(userId: string): Promise<number> {
    return this.notifications.count({ where: { userId, readAt: IsNull() } });
  }

  /** Vrai si la notification existe pour ce compte (lue ou non). */
  async markRead(userId: string, id: string): Promise<boolean> {
    const notification = await this.notifications.findOne({
      where: { id, userId },
    });
    if (notification === null) return false;
    if (notification.readAt === null) {
      await this.notifications.update({ id, userId }, { readAt: new Date() });
    }
    return true;
  }

  async markAllRead(userId: string): Promise<void> {
    await this.notifications.update(
      { userId, readAt: IsNull() },
      { readAt: new Date() },
    );
  }
}
