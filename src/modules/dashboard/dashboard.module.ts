import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Incident } from '../incidents/entities/incident.entity';
import { Lease } from '../leases/entities/lease.entity';
import { Property } from '../properties/entities/property.entity';
import { RentPayment } from '../rents/entities/rent-payment.entity';
import { RentsModule } from '../rents/rents.module';
import { DashboardController } from './dashboard.controller';
import { GetOwnerSummaryUseCase } from './use-cases/get-owner-summary.use-case';

@Module({
  imports: [
    TypeOrmModule.forFeature([Property, Lease, RentPayment, Incident]),
    RentsModule,
  ],
  controllers: [DashboardController],
  providers: [GetOwnerSummaryUseCase],
})
export class DashboardModule {}
