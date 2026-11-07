import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Lease } from '../leases/entities/lease.entity';
import { TenantsController } from './controllers/tenants.controller';
import { Tenant } from './entities/tenant.entity';
import { TenantLeasesReader } from './use-cases/tenant-leases.reader';
import {
  CreateTenantUseCase,
  DeleteTenantUseCase,
  GetTenantUseCase,
  ListTenantsUseCase,
  UpdateTenantUseCase,
} from './use-cases/tenant.use-cases';

@Module({
  imports: [TypeOrmModule.forFeature([Tenant, Lease])],
  controllers: [TenantsController],
  providers: [
    TenantLeasesReader,
    ListTenantsUseCase,
    GetTenantUseCase,
    CreateTenantUseCase,
    UpdateTenantUseCase,
    DeleteTenantUseCase,
  ],
})
export class TenantsModule {}
