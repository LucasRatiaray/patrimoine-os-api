import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ILike, Repository, type FindOptionsWhere } from 'typeorm';
import { err, ok, type Result } from '../../../shared/result';
import { escapeLikePattern } from '../../../shared/sql/escape-like-pattern';
import type { Lease } from '../../leases/entities/lease.entity';
import type { CreateTenantDto } from '../dto/create-tenant.dto';
import type { UpdateTenantDto } from '../dto/update-tenant.dto';
import { Tenant } from '../entities/tenant.entity';
import { TenantLeasesReader } from './tenant-leases.reader';

export type TenantView = { tenant: Tenant; leases: Lease[] };
export type TenantNotFound = { code: 'TENANT_NOT_FOUND' };
export type DeleteTenantError =
  TenantNotFound | { code: 'TENANT_HAS_ACTIVE_LEASE' };

function assignDefined(tenant: Tenant, changes: UpdateTenantDto): void {
  const { firstName, lastName, email, phone } = changes;

  if (firstName !== undefined) tenant.firstName = firstName;
  if (lastName !== undefined) tenant.lastName = lastName;
  if (email !== undefined) tenant.email = email;
  if (phone !== undefined) tenant.phone = phone;
}

@Injectable()
export class ListTenantsUseCase {
  constructor(
    @InjectRepository(Tenant)
    private readonly tenants: Repository<Tenant>,
    private readonly leasesReader: TenantLeasesReader,
  ) {}

  async execute(ownerId: string, search?: string): Promise<TenantView[]> {
    const base: FindOptionsWhere<Tenant> = { ownerId };
    const pattern = search ? `%${escapeLikePattern(search)}%` : null;

    const where: FindOptionsWhere<Tenant>[] = pattern
      ? [
          { ...base, firstName: ILike(pattern) },
          { ...base, lastName: ILike(pattern) },
          { ...base, email: ILike(pattern) },
        ]
      : [base];

    const tenants = await this.tenants.find({
      where,
      order: { lastName: 'ASC', firstName: 'ASC', id: 'ASC' },
    });

    const leases = await this.leasesReader.byTenant(tenants.map((t) => t.id));

    return tenants.map((tenant) => ({
      tenant,
      leases: leases.get(tenant.id) ?? [],
    }));
  }
}

@Injectable()
export class GetTenantUseCase {
  constructor(
    @InjectRepository(Tenant)
    private readonly tenants: Repository<Tenant>,
    private readonly leasesReader: TenantLeasesReader,
  ) {}

  async execute(
    ownerId: string,
    tenantId: string,
  ): Promise<Result<TenantView, TenantNotFound>> {
    const tenant = await this.tenants.findOne({
      where: { id: tenantId, ownerId },
    });

    if (tenant === null) {
      return err({ code: 'TENANT_NOT_FOUND' });
    }

    const leases = await this.leasesReader.byTenant([tenant.id]);
    return ok({ tenant, leases: leases.get(tenant.id) ?? [] });
  }
}

@Injectable()
export class CreateTenantUseCase {
  constructor(
    @InjectRepository(Tenant)
    private readonly tenants: Repository<Tenant>,
  ) {}

  async execute(ownerId: string, dto: CreateTenantDto): Promise<TenantView> {
    const tenant = this.tenants.create({ ownerId, phone: '' });
    assignDefined(tenant, dto);

    return { tenant: await this.tenants.save(tenant), leases: [] };
  }
}

@Injectable()
export class UpdateTenantUseCase {
  constructor(
    @InjectRepository(Tenant)
    private readonly tenants: Repository<Tenant>,
    private readonly leasesReader: TenantLeasesReader,
  ) {}

  async execute(
    ownerId: string,
    tenantId: string,
    dto: UpdateTenantDto,
  ): Promise<Result<TenantView, TenantNotFound>> {
    const tenant = await this.tenants.findOne({
      where: { id: tenantId, ownerId },
    });

    if (tenant === null) {
      return err({ code: 'TENANT_NOT_FOUND' });
    }

    assignDefined(tenant, dto);
    const saved = await this.tenants.save(tenant);
    const leases = await this.leasesReader.byTenant([saved.id]);

    return ok({ tenant: saved, leases: leases.get(saved.id) ?? [] });
  }
}

@Injectable()
export class DeleteTenantUseCase {
  constructor(
    @InjectRepository(Tenant)
    private readonly tenants: Repository<Tenant>,
    private readonly leasesReader: TenantLeasesReader,
  ) {}

  /** Suppression logique, refusée tant qu'un bail est en cours. */
  async execute(
    ownerId: string,
    tenantId: string,
  ): Promise<Result<void, DeleteTenantError>> {
    const tenant = await this.tenants.findOne({
      where: { id: tenantId, ownerId },
    });

    if (tenant === null) {
      return err({ code: 'TENANT_NOT_FOUND' });
    }

    const leases = await this.leasesReader.byTenant([tenant.id]);
    if (leases.get(tenant.id)?.some((lease) => lease.isActive())) {
      return err({ code: 'TENANT_HAS_ACTIVE_LEASE' });
    }

    await this.tenants.softDelete({ id: tenant.id, ownerId });
    return ok(undefined);
  }
}
