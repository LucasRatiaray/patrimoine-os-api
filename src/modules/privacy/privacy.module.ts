import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ApplicationDocument } from '../applications/entities/application-document.entity';
import { RentalApplication } from '../applications/entities/rental-application.entity';
import { ChatMessage } from '../chat/entities/chat-message.entity';
import { Conversation } from '../chat/entities/conversation.entity';
import { IncidentAttachment } from '../incidents/entities/incident-attachment.entity';
import { Incident } from '../incidents/entities/incident.entity';
import { Lease } from '../leases/entities/lease.entity';
import { PushDevice } from '../notifications/entities/push-device.entity';
import { PropertyComparison } from '../properties/entities/property-comparison.entity';
import { PropertyFile } from '../properties/entities/property-file.entity';
import { Property } from '../properties/entities/property.entity';
import { RentPayment } from '../rents/entities/rent-payment.entity';
import { RentReminder } from '../rents/entities/rent-reminder.entity';
import { TenantPortalModule } from '../tenant-portal/tenant-portal.module';
import { Tenant } from '../tenants/entities/tenant.entity';
import { PersonalDataCollector } from './personal-data.collector';

/** Droits RGPD sur les données métier : portabilité (Art. 20) et effacement (Art. 17). */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      Property,
      PropertyFile,
      PropertyComparison,
      Tenant,
      Lease,
      RentPayment,
      RentReminder,
      Incident,
      IncidentAttachment,
      RentalApplication,
      ApplicationDocument,
      Conversation,
      ChatMessage,
      PushDevice,
    ]),
    TenantPortalModule,
  ],
  providers: [PersonalDataCollector],
  exports: [PersonalDataCollector],
})
export class PrivacyModule {}
