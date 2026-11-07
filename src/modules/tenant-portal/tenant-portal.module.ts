import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Lease } from '../leases/entities/lease.entity';
import { RentPayment } from '../rents/entities/rent-payment.entity';
import { RentReminder } from '../rents/entities/rent-reminder.entity';
import { RentsModule } from '../rents/rents.module';
import { Tenant } from '../tenants/entities/tenant.entity';
import { User } from '../users/entities/user.entity';
import { TenantAccountResolver } from './services/tenant-account.resolver';
import { TenantPortalController } from './tenant-portal.controller';
import {
  GetPortalOverviewUseCase,
  ListPortalRemindersUseCase,
  ListPortalRentsUseCase,
  PortalLeasesReader,
} from './use-cases/tenant-portal.use-cases';

@Module({
  imports: [
    TypeOrmModule.forFeature([User, Tenant, Lease, RentPayment, RentReminder]),
    RentsModule,
  ],
  controllers: [TenantPortalController],
  providers: [
    TenantAccountResolver,
    PortalLeasesReader,
    GetPortalOverviewUseCase,
    ListPortalRentsUseCase,
    ListPortalRemindersUseCase,
  ],
  // Le module incidents identifie lui aussi le locataire connecté.
  exports: [TenantAccountResolver, PortalLeasesReader],
})
export class TenantPortalModule {}
