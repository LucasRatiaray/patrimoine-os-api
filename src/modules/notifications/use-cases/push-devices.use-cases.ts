import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PushDevice, PushPlatform } from '../entities/push-device.entity';

@Injectable()
export class RegisterPushDeviceUseCase {
  constructor(
    @InjectRepository(PushDevice)
    private readonly devices: Repository<PushDevice>,
  ) {}

  /**
   * Rattache l'appareil au compte connecté. Si le jeton appartenait à un autre
   * compte (changement d'utilisateur sur le même téléphone), il change de
   * propriétaire : l'ancien compte ne reçoit plus rien sur cet appareil.
   */
  async execute(
    userId: string,
    token: string,
    platform: PushPlatform,
  ): Promise<void> {
    await this.devices.upsert({ userId, token, platform }, ['token']);
  }
}

@Injectable()
export class UnregisterPushDeviceUseCase {
  constructor(
    @InjectRepository(PushDevice)
    private readonly devices: Repository<PushDevice>,
  ) {}

  /** À la déconnexion. Ne touche qu'aux appareils du compte connecté. */
  async execute(userId: string, token: string): Promise<void> {
    await this.devices.delete({ userId, token });
  }
}
