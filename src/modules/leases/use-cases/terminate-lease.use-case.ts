import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { err, ok, type Result } from '../../../shared/result';
import {
  Property,
  PropertyStatus,
} from '../../properties/entities/property.entity';
import { Lease } from '../entities/lease.entity';

export type TerminateLeaseError =
  | { code: 'LEASE_NOT_FOUND' }
  | { code: 'LEASE_ALREADY_TERMINATED' }
  | { code: 'INVALID_DATES' };

@Injectable()
export class TerminateLeaseUseCase {
  constructor(private readonly dataSource: DataSource) {}

  async execute(
    ownerId: string,
    leaseId: string,
    endDate: string,
  ): Promise<Result<Lease, TerminateLeaseError>> {
    return this.dataSource.transaction(async (manager) => {
      const lease = await manager.findOne(Lease, {
        where: { id: leaseId, ownerId },
        lock: { mode: 'pessimistic_write' },
      });

      if (lease === null) {
        return err({ code: 'LEASE_NOT_FOUND' });
      }
      if (!lease.isActive()) {
        return err({ code: 'LEASE_ALREADY_TERMINATED' });
      }
      if (endDate < lease.startDate) {
        return err({ code: 'INVALID_DATES' });
      }

      lease.terminatedAt = endDate;
      await manager.save(lease);

      // Libère le bien, sauf s'il a été passé en travaux entre-temps.
      const property = await manager.findOne(Property, {
        where: { id: lease.propertyId },
        withDeleted: true,
      });
      if (property !== null && property.status === PropertyStatus.Occupied) {
        property.status = PropertyStatus.Vacant;
        await manager.save(property);
      }

      return ok(lease);
    });
  }
}
