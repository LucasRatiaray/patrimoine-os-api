import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Not, Repository } from 'typeorm';
import { Tenant } from '../../tenants/entities/tenant.entity';
import { User, UserRole } from '../../users/entities/user.entity';
import {
  Notification,
  NotificationType,
} from '../entities/notification.entity';
import { PushDevice } from '../entities/push-device.entity';
import {
  EXPO_BATCH_SIZE,
  ExpoPushClient,
  type ExpoPushMessage,
} from './expo-push.client';

/** Contenu affiché sur le téléphone ; `data` sert à ouvrir le bon écran au toucher. */
export type PushPayload = {
  title: string;
  body: string;
  data: { type: 'chat' | 'incident' | 'rent'; [key: string]: string };
};

/** Notification enregistrée pour la cloche de l'application. */
export type InAppPayload = {
  type: NotificationType;
  title: string;
  body: string;
  /** Identifiants de l'élément à ouvrir (incident, loyer, candidature…). */
  target: Record<string, string>;
};

const BODY_MAX_LENGTH = 140;
const IN_APP_TITLE_MAX_LENGTH = 200;
const IN_APP_BODY_MAX_LENGTH = 500;

export function truncate(text: string, max = BODY_MAX_LENGTH): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length <= max ? clean : `${clean.slice(0, max - 1)}…`;
}

/**
 * Envoie des notifications aux appareils des comptes concernés et les
 * enregistre pour la cloche de l'application (sauf les messages, qui ont
 * leur propre compteur). Toujours best-effort : une notification non
 * délivrée ne doit jamais faire échouer l'action métier qui l'a déclenchée
 * (message, incident, relance).
 */
@Injectable()
export class PushNotificationService {
  private readonly logger = new Logger(PushNotificationService.name);

  constructor(
    @InjectRepository(PushDevice)
    private readonly devices: Repository<PushDevice>,
    @InjectRepository(User)
    private readonly users: Repository<User>,
    @InjectRepository(Tenant)
    private readonly tenants: Repository<Tenant>,
    @InjectRepository(Notification)
    private readonly notifications: Repository<Notification>,
    private readonly expo: ExpoPushClient,
  ) {}

  async notifyUsers(userIds: string[], payload: PushPayload): Promise<void> {
    const unique = [...new Set(userIds)];
    if (unique.length === 0) return;

    const { type, ...target } = payload.data;
    if (type !== 'chat') {
      await this.notifyInApp(unique, {
        type:
          type === 'incident'
            ? NotificationType.Incident
            : NotificationType.Rent,
        title: payload.title,
        body: payload.body,
        target,
      });
    }

    try {
      const devices = await this.devices.find({
        where: { userId: In(unique) },
        select: { id: true, token: true },
      });
      for (let i = 0; i < devices.length; i += EXPO_BATCH_SIZE) {
        await this.sendBatch(devices.slice(i, i + EXPO_BATCH_SIZE), payload);
      }
    } catch (error) {
      this.logger.warn(
        `Notification « ${payload.data.type} » non envoyée : ${(error as Error).message}`,
      );
    }
  }

  /** Enregistre une notification dans l'application, sans l'envoyer au téléphone. */
  async notifyInApp(userIds: string[], payload: InAppPayload): Promise<void> {
    const unique = [...new Set(userIds)];
    if (unique.length === 0) return;
    try {
      await this.notifications.insert(
        unique.map((userId) => ({
          userId,
          type: payload.type,
          title: truncate(payload.title, IN_APP_TITLE_MAX_LENGTH),
          body: truncate(payload.body, IN_APP_BODY_MAX_LENGTH),
          target: payload.target,
        })),
      );
    } catch (error) {
      this.logger.warn(
        `Notification « ${payload.type} » non enregistrée : ${(error as Error).message}`,
      );
    }
  }

  /**
   * Comptes locataire reliés à une fiche locataire (même e-mail, vérifié) :
   * c'est ainsi que le portail locataire rattache un compte à ses baux.
   */
  async tenantAccountIds(tenantId: string): Promise<string[]> {
    const tenant = await this.tenants.findOne({
      where: { id: tenantId },
      select: { id: true, email: true },
      withDeleted: true,
    });
    if (tenant === null) return [];
    const accounts = await this.users.find({
      where: {
        email: tenant.email.toLowerCase(),
        role: UserRole.Tenant,
        emailVerifiedAt: Not(IsNull()),
      },
      select: { id: true },
    });
    return accounts.map((u) => u.id);
  }

  private async sendBatch(
    devices: PushDevice[],
    payload: PushPayload,
  ): Promise<void> {
    const messages: ExpoPushMessage[] = devices.map((device) => ({
      to: device.token,
      title: payload.title,
      body: truncate(payload.body),
      data: payload.data,
      sound: 'default',
      channelId: 'default',
      priority: 'high',
    }));
    const tickets = await this.expo.send(messages);

    // Application désinstallée ou jeton révoqué : on oublie l'appareil.
    const stale = tickets
      .map((ticket, i) =>
        ticket.status === 'error' &&
        ticket.details?.error === 'DeviceNotRegistered'
          ? devices[i]?.id
          : undefined,
      )
      .filter((id): id is string => id !== undefined);
    if (stale.length > 0) {
      await this.devices.delete({ id: In(stale) });
    }
  }
}
