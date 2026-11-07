import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LeasesController } from './controllers/leases.controller';
import { Lease } from './entities/lease.entity';
import { CreateLeaseUseCase } from './use-cases/create-lease.use-case';
import {
  GetLeaseUseCase,
  ListLeasesUseCase,
} from './use-cases/lease-queries.use-cases';
import { TerminateLeaseUseCase } from './use-cases/terminate-lease.use-case';

@Module({
  imports: [TypeOrmModule.forFeature([Lease])],
  controllers: [LeasesController],
  providers: [
    ListLeasesUseCase,
    GetLeaseUseCase,
    CreateLeaseUseCase,
    TerminateLeaseUseCase,
  ],
})
export class LeasesModule {}
