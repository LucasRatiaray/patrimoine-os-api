import type { Repository } from 'typeorm';
import type { Tenant } from '../../tenants/entities/tenant.entity';
import type { User } from '../../users/entities/user.entity';
import type { PushDevice } from '../entities/push-device.entity';
import type {
  ExpoPushClient,
  ExpoPushMessage,
  ExpoPushTicket,
} from './expo-push.client';
import {
  PushNotificationService,
  truncate,
  type PushPayload,
} from './push-notification.service';

const payload: PushPayload = {
  title: 'Nouveau message de Jean Dupont',
  body: 'Bonjour',
  data: { type: 'chat', conversationId: 'c1' },
};

describe('PushNotificationService', () => {
  let devices: {
    find: jest.Mock;
    delete: jest.Mock;
  };
  let users: { find: jest.Mock };
  let tenants: { findOne: jest.Mock };
  let expo: { send: jest.Mock<Promise<ExpoPushTicket[]>, [ExpoPushMessage[]]> };
  let service: PushNotificationService;

  beforeEach(() => {
    devices = {
      find: jest.fn().mockResolvedValue([
        { id: 'd1', token: 'ExponentPushToken[a]' },
        { id: 'd2', token: 'ExponentPushToken[b]' },
      ]),
      delete: jest.fn().mockResolvedValue({ affected: 1 }),
    };
    users = { find: jest.fn() };
    tenants = { findOne: jest.fn() };
    expo = {
      send: jest
        .fn<Promise<ExpoPushTicket[]>, [ExpoPushMessage[]]>()
        .mockResolvedValue([
          { status: 'ok', id: 't1' },
          { status: 'ok', id: 't2' },
        ]),
    };
    service = new PushNotificationService(
      devices as unknown as Repository<PushDevice>,
      users as unknown as Repository<User>,
      tenants as unknown as Repository<Tenant>,
      expo as unknown as ExpoPushClient,
    );
  });

  it('envoie un message par appareil, avec les données qui ouvrent le bon écran', async () => {
    await service.notifyUsers(['u1', 'u1', 'u2'], payload);

    const [messages] = expo.send.mock.calls[0];
    expect(messages).toHaveLength(2);
    expect(messages[0]).toMatchObject({
      to: 'ExponentPushToken[a]',
      title: payload.title,
      body: 'Bonjour',
      data: { type: 'chat', conversationId: 'c1' },
      sound: 'default',
    });
  });

  it('ne sollicite ni la base ni Expo sans destinataire', async () => {
    await service.notifyUsers([], payload);

    expect(devices.find).not.toHaveBeenCalled();
    expect(expo.send).not.toHaveBeenCalled();
  });

  it('oublie les appareils dont l’application a été désinstallée', async () => {
    expo.send.mockResolvedValue([
      { status: 'ok', id: 't1' },
      {
        status: 'error',
        message: 'not registered',
        details: { error: 'DeviceNotRegistered' },
      },
    ]);

    await service.notifyUsers(['u1'], payload);

    expect(devices.delete).toHaveBeenCalledWith({
      id: expect.objectContaining({ _value: ['d2'] }) as unknown,
    });
  });

  it('découpe les envois par lots de 100 (limite Expo)', async () => {
    devices.find.mockResolvedValue(
      Array.from({ length: 150 }, (_, i) => ({
        id: `d${i}`,
        token: `ExponentPushToken[${i}]`,
      })),
    );
    expo.send.mockResolvedValue([]);

    await service.notifyUsers(['u1'], payload);

    expect(expo.send.mock.calls.map(([batch]) => batch.length)).toEqual([
      100, 50,
    ]);
  });

  it('ne fait jamais échouer l’action métier si Expo est injoignable', async () => {
    expo.send.mockRejectedValue(new Error('fetch failed'));

    await expect(service.notifyUsers(['u1'], payload)).resolves.toBeUndefined();
  });

  it('retrouve les comptes locataire vérifiés d’une fiche par son e-mail', async () => {
    tenants.findOne.mockResolvedValue({ id: 't1', email: 'Alice@Example.com' });
    users.find.mockResolvedValue([{ id: 'u1' }]);

    await expect(service.tenantAccountIds('t1')).resolves.toEqual(['u1']);
    expect(users.find).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          email: 'alice@example.com',
        }) as unknown,
      }),
    );
  });

  it('aucun compte pour une fiche inconnue', async () => {
    tenants.findOne.mockResolvedValue(null);

    await expect(service.tenantAccountIds('absent')).resolves.toEqual([]);
    expect(users.find).not.toHaveBeenCalled();
  });
});

describe('truncate', () => {
  it('raccourcit un long message et normalise les espaces', () => {
    expect(truncate('a  b\n c')).toBe('a b c');
    const long = truncate('x'.repeat(300));
    expect(long).toHaveLength(140);
    expect(long.endsWith('…')).toBe(true);
  });
});
