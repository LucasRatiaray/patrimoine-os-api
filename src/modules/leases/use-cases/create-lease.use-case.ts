import { Injectable } from '@nestjs/common';
import {
  DataSource,
  IsNull,
  QueryFailedError,
  type EntityManager,
} from 'typeorm';
import { err, ok, type Result } from '../../../shared/result';
import {
  Property,
  PropertyStatus,
} from '../../properties/entities/property.entity';
import { Tenant } from '../../tenants/entities/tenant.entity';
import type { CreateLeaseDto } from '../dto/create-lease.dto';
import { Lease } from '../entities/lease.entity';

export type CreateLeaseError =
  | { code: 'PROPERTY_NOT_FOUND' }
  | { code: 'TENANT_NOT_FOUND' }
  | { code: 'INVALID_DATES' }
  | { code: 'PROPERTY_ALREADY_LEASED' }
  | { code: 'TENANT_ALREADY_HAS_LEASE' };

const UNIQUE_VIOLATION = '23505';

/** Traduit la violation d'un index unique « bail actif » en erreur métier. */
function activeLeaseConflict(error: unknown): CreateLeaseError | null {
  if (!(error instanceof QueryFailedError)) {
    return null;
  }

  const driverError = error.driverError as {
    code?: string;
    constraint?: string;
  };
  if (driverError.code !== UNIQUE_VIOLATION) {
    return null;
  }

  switch (driverError.constraint) {
    case 'UQ_leases_active_property':
      return { code: 'PROPERTY_ALREADY_LEASED' };
    case 'UQ_leases_active_tenant':
      return { code: 'TENANT_ALREADY_HAS_LEASE' };
    default:
      return null;
  }
}

@Injectable()
export class CreateLeaseUseCase {
  constructor(private readonly dataSource: DataSource) {}

  async execute(
    ownerId: string,
    dto: CreateLeaseDto,
  ): Promise<Result<Lease, CreateLeaseError>> {
    if (dto.leaseEnd !== undefined && dto.leaseEnd < dto.leaseStart) {
      return err({ code: 'INVALID_DATES' });
    }

    try {
      return await this.dataSource.transaction((manager) =>
        this.createInTransaction(manager, ownerId, dto),
      );
    } catch (error) {
      // Filet de sécurité : deux créations simultanées passent les contrôles
      // applicatifs, l'index unique partiel tranche.
      const conflict = activeLeaseConflict(error);
      if (conflict !== null) {
        return err(conflict);
      }
      throw error;
    }
  }

  private async createInTransaction(
    manager: EntityManager,
    ownerId: string,
    dto: CreateLeaseDto,
  ): Promise<Result<Lease, CreateLeaseError>> {
    // Verrou sur le bien : sérialise les créations de bail concurrentes.
    const property = await manager.findOne(Property, {
      where: { id: dto.propertyId, ownerId },
      lock: { mode: 'pessimistic_write' },
    });
    if (property === null) {
      return err({ code: 'PROPERTY_NOT_FOUND' });
    }

    const tenant = await manager.findOne(Tenant, {
      where: { id: dto.tenantId, ownerId },
    });
    if (tenant === null) {
      return err({ code: 'TENANT_NOT_FOUND' });
    }

    if (
      await manager.exists(Lease, {
        where: { propertyId: property.id, terminatedAt: IsNull() },
      })
    ) {
      return err({ code: 'PROPERTY_ALREADY_LEASED' });
    }

    if (
      await manager.exists(Lease, {
        where: { tenantId: tenant.id, terminatedAt: IsNull() },
      })
    ) {
      return err({ code: 'TENANT_ALREADY_HAS_LEASE' });
    }

    const lease = await manager.save(
      manager.create(Lease, {
        ownerId,
        propertyId: property.id,
        tenantId: tenant.id,
        monthlyRent: dto.monthlyRent,
        charges: dto.charges,
        deposit: dto.deposit,
        startDate: dto.leaseStart,
        endDate: dto.leaseEnd ?? null,
        durationLabel: dto.leaseDuration,
        terminatedAt: null,
      }),
    );

    // Le bien reflète les conditions du bail en cours.
    property.status = PropertyStatus.Occupied;
    property.monthlyRent = dto.monthlyRent;
    property.charges = dto.charges;
    property.deposit = dto.deposit;
    await manager.save(property);

    lease.property = property;
    lease.tenant = tenant;
    return ok(lease);
  }
}
