import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../../core/config/env.config';

/** Message au format de l'API d'envoi Expo (https://docs.expo.dev/push-notifications/sending-notifications/). */
export type ExpoPushMessage = {
  to: string;
  title: string;
  body: string;
  data?: Record<string, string>;
  sound?: 'default';
  channelId?: string;
  priority?: 'default' | 'high';
};

export type ExpoPushTicket =
  | { status: 'ok'; id: string }
  | {
      status: 'error';
      message: string;
      details?: { error?: string };
    };

const SEND_URL = 'https://exp.host/--/api/v2/push/send';
/** Limite imposée par Expo par requête. */
export const EXPO_BATCH_SIZE = 100;
const TIMEOUT_MS = 10_000;

/**
 * Client HTTP minimal du service de notifications Expo, qui relaie vers FCM
 * (Android) et APNs (iOS). Renvoie un ticket par message, dans le même ordre.
 */
@Injectable()
export class ExpoPushClient {
  constructor(private readonly config: ConfigService<Env, true>) {}

  async send(messages: ExpoPushMessage[]): Promise<ExpoPushTicket[]> {
    const accessToken = this.config.get('EXPO_ACCESS_TOKEN', { infer: true });
    const response = await fetch(SEND_URL, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      body: JSON.stringify(messages),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });

    if (!response.ok) {
      throw new Error(`Expo push a répondu ${response.status}`);
    }
    const payload = (await response.json()) as { data?: ExpoPushTicket[] };
    return payload.data ?? [];
  }
}
