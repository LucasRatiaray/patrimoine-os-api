import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Tenant } from '../tenants/entities/tenant.entity';
import { User } from '../users/entities/user.entity';
import { PushDevice } from './entities/push-device.entity';
import { NotificationsController } from './notifications.controller';
import { ExpoPushClient } from './services/expo-push.client';
import { PushNotificationService } from './services/push-notification.service';
import {
  RegisterPushDeviceUseCase,
  UnregisterPushDeviceUseCase,
} from './use-cases/push-devices.use-cases';

@Module({
  imports: [TypeOrmModule.forFeature([PushDevice, User, Tenant])],
  controllers: [NotificationsController],
  providers: [
    ExpoPushClient,
    PushNotificationService,
    RegisterPushDeviceUseCase,
    UnregisterPushDeviceUseCase,
  ],
  // Messagerie, incidents et relances de loyer déclenchent des notifications.
  exports: [PushNotificationService],
})
export class NotificationsModule {}
