import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import type { Repository } from 'typeorm';
import { RegisterPushDeviceDto } from './dto/push-device.dto';
import { PushDevice, PushPlatform } from './entities/push-device.entity';
import {
  RegisterPushDeviceUseCase,
  UnregisterPushDeviceUseCase,
} from './use-cases/push-devices.use-cases';

describe('RegisterPushDeviceDto', () => {
  const check = (body: object) =>
    validate(plainToInstance(RegisterPushDeviceDto, body));

  it('accepte un jeton Expo et une plateforme connue', async () => {
    await expect(
      check({ token: 'ExponentPushToken[abcDEF123_-]', platform: 'android' }),
    ).resolves.toHaveLength(0);
    await expect(
      check({ token: 'ExpoPushToken[abc]', platform: 'ios' }),
    ).resolves.toHaveLength(0);
  });

  it('refuse un jeton arbitraire ou une plateforme inconnue', async () => {
    expect(
      await check({ token: 'https://evil.example', platform: 'android' }),
    ).not.toHaveLength(0);
    expect(
      await check({ token: 'ExponentPushToken[abc]', platform: 'web' }),
    ).not.toHaveLength(0);
  });
});

describe('enregistrement des appareils', () => {
  let devices: { upsert: jest.Mock; delete: jest.Mock };

  beforeEach(() => {
    devices = { upsert: jest.fn(), delete: jest.fn() };
  });

  it('rattache le jeton au compte connecté, en remplaçant un ancien propriétaire', async () => {
    const useCase = new RegisterPushDeviceUseCase(
      devices as unknown as Repository<PushDevice>,
    );

    await useCase.execute('u1', 'ExponentPushToken[a]', PushPlatform.Ios);

    expect(devices.upsert).toHaveBeenCalledWith(
      { userId: 'u1', token: 'ExponentPushToken[a]', platform: 'ios' },
      ['token'],
    );
  });

  it('ne supprime que l’appareil du compte connecté', async () => {
    const useCase = new UnregisterPushDeviceUseCase(
      devices as unknown as Repository<PushDevice>,
    );

    await useCase.execute('u1', 'ExponentPushToken[a]');

    expect(devices.delete).toHaveBeenCalledWith({
      userId: 'u1',
      token: 'ExponentPushToken[a]',
    });
  });
});
