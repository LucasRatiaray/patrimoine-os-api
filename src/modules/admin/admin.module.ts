import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RentalApplication } from '../applications/entities/rental-application.entity';
import { Incident } from '../incidents/entities/incident.entity';
import { Lease } from '../leases/entities/lease.entity';
import { Property } from '../properties/entities/property.entity';
import { RentPayment } from '../rents/entities/rent-payment.entity';
import { User } from '../users/entities/user.entity';
import { AdminController } from './admin.controller';
import { GetAdminOverviewUseCase } from './use-cases/admin-overview.use-case';
import {
  AdminUserActionsUseCase,
  ListAdminUsersUseCase,
} from './use-cases/admin-users.use-cases';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      User,
      Property,
      Lease,
      RentPayment,
      Incident,
      RentalApplication,
    ]),
  ],
  controllers: [AdminController],
  providers: [
    GetAdminOverviewUseCase,
    ListAdminUsersUseCase,
    AdminUserActionsUseCase,
  ],
})
export class AdminModule {}
