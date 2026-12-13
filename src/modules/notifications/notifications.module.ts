import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Tenant } from '../tenants/entities/tenant.entity';
import { User } from '../users/entities/user.entity';
import { Notification } from './entities/notification.entity';
import { PushDevice } from './entities/push-device.entity';
import { InAppNotificationsController } from './in-app-notifications.controller';
import { NotificationsController } from './notifications.controller';
import { ExpoPushClient } from './services/expo-push.client';
import { PushNotificationService } from './services/push-notification.service';
import {
  RegisterPushDeviceUseCase,
  UnregisterPushDeviceUseCase,
} from './use-cases/push-devices.use-cases';
import { InAppNotificationsUseCases } from './use-cases/in-app-notifications.use-cases';

@Module({
  imports: [TypeOrmModule.forFeature([PushDevice, Notification, User, Tenant])],
  controllers: [NotificationsController, InAppNotificationsController],
  providers: [
    ExpoPushClient,
    PushNotificationService,
    RegisterPushDeviceUseCase,
    UnregisterPushDeviceUseCase,
    InAppNotificationsUseCases,
  ],
  // Messagerie, incidents, relances de loyer et candidatures déclenchent des notifications.
  exports: [PushNotificationService],
})
export class NotificationsModule {}
