import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TenantPortalModule } from '../tenant-portal/tenant-portal.module';
import { User } from '../users/entities/user.entity';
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

@Module({
  imports: [
    TypeOrmModule.forFeature([Incident, IncidentEvent, User]),
    TenantPortalModule,
  ],
  controllers: [IncidentsController],
  providers: [
    IncidentScope,
    ListIncidentsUseCase,
    GetIncidentUseCase,
    CreateIncidentUseCase,
    UpdateIncidentStatusUseCase,
  ],
})
export class IncidentsModule {}
