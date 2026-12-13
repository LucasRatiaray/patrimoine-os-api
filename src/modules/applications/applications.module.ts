import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Property } from '../properties/entities/property.entity';
import { NotificationsModule } from '../notifications/notifications.module';
import { PropertiesModule } from '../properties/properties.module';
import { ApplicationsController } from './applications.controller';
import { ApplicationDocument } from './entities/application-document.entity';
import { RentalApplication } from './entities/rental-application.entity';
import {
  GetApplicationDocumentUseCase,
  GetApplicationUseCase,
  ListApplicationsUseCase,
  ListListingsUseCase,
  SubmitApplicationUseCase,
  UpdateApplicationStatusUseCase,
} from './use-cases/applications.use-cases';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      RentalApplication,
      ApplicationDocument,
      Property,
    ]),
    PropertiesModule,
    NotificationsModule,
  ],
  controllers: [ApplicationsController],
  providers: [
    ListListingsUseCase,
    ListApplicationsUseCase,
    GetApplicationUseCase,
    SubmitApplicationUseCase,
    UpdateApplicationStatusUseCase,
    GetApplicationDocumentUseCase,
  ],
})
export class ApplicationsModule {}
