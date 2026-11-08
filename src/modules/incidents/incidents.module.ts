import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { NotificationsModule } from '../notifications/notifications.module';
import { TenantPortalModule } from '../tenant-portal/tenant-portal.module';
import { User } from '../users/entities/user.entity';
import { IncidentAttachment } from './entities/incident-attachment.entity';
import { IncidentEvent } from './entities/incident-event.entity';
import { Incident } from './entities/incident.entity';
import { IncidentsController } from './incidents.controller';
import {
  CreateIncidentUseCase,
  GetIncidentUseCase,
  IncidentScope,
  ListIncidentsUseCase,
  UpdateIncidentStatusUseCase,
} from './use-cases/incidents.use-cases';
import {
  AddIncidentAttachmentsUseCase,
  GetIncidentAttachmentUseCase,
} from './use-cases/incident-attachments.use-cases';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Incident,
      IncidentEvent,
      IncidentAttachment,
      User,
    ]),
    TenantPortalModule,
    NotificationsModule,
  ],
  controllers: [IncidentsController],
  providers: [
    IncidentScope,
    ListIncidentsUseCase,
    GetIncidentUseCase,
    CreateIncidentUseCase,
    UpdateIncidentStatusUseCase,
    AddIncidentAttachmentsUseCase,
    GetIncidentAttachmentUseCase,
  ],
})
export class IncidentsModule {}
