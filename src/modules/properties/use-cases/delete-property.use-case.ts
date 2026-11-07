import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { err, ok, type Result } from '../../../shared/result';
import { Lease } from '../../leases/entities/lease.entity';
import { Property } from '../entities/property.entity';
import type { PropertyNotFound } from './get-property.use-case';

export type DeletePropertyError =
  PropertyNotFound | { code: 'PROPERTY_HAS_ACTIVE_LEASE' };

@Injectable()
export class DeletePropertyUseCase {
  constructor(
    @InjectRepository(Property)
    private readonly properties: Repository<Property>,
    @InjectRepository(Lease)
    private readonly leases: Repository<Lease>,
  ) {}

  /**
   * Suppression logique, refusée tant qu'un bail est en cours : les baux et
   * quittances rattachés au bien doivent rester consultables (obligations
   * comptables du bailleur).
   */
  async execute(
    ownerId: string,
    propertyId: string,
  ): Promise<Result<void, DeletePropertyError>> {
    const hasActiveLease = await this.leases.exists({
      where: { propertyId, ownerId, terminatedAt: IsNull() },
    });
    if (hasActiveLease) {
      return err({ code: 'PROPERTY_HAS_ACTIVE_LEASE' });
    }

    const { affected } = await this.properties.softDelete({
      id: propertyId,
      ownerId,
    });

    return affected ? ok(undefined) : err({ code: 'PROPERTY_NOT_FOUND' });
  }
}
