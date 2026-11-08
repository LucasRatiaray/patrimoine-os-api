import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { FileStorageService } from '../../../core/storage/file-storage.service';
import { err, ok, type Result } from '../../../shared/result';
import { Lease } from '../../leases/entities/lease.entity';
import { PropertyComparison } from '../entities/property-comparison.entity';
import { PropertyFile } from '../entities/property-file.entity';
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
    @InjectRepository(PropertyFile)
    private readonly files: Repository<PropertyFile>,
    @InjectRepository(PropertyComparison)
    private readonly comparisons: Repository<PropertyComparison>,
    private readonly storage: FileStorageService,
  ) {}

  /**
   * Suppression logique, refusée tant qu'un bail est en cours : les baux et
   * quittances rattachés au bien doivent rester consultables (obligations
   * comptables du bailleur). Les photos, documents et comparatifs déposés,
   * eux, n'ont plus d'usage : ils sont effacés avec le bien.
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

    if (!affected) {
      return err({ code: 'PROPERTY_NOT_FOUND' });
    }

    const [files, comparisons] = await Promise.all([
      this.files.find({ where: { propertyId } }),
      this.comparisons.find({ where: { propertyId } }),
    ]);
    if (files.length > 0) {
      await this.files.delete({ propertyId });
    }
    if (comparisons.length > 0) {
      await this.comparisons.delete({ propertyId });
    }
    const keys = [
      ...files.map((f) => f.storageKey),
      ...comparisons.flatMap((c) => c.storageKeys()),
    ];
    await Promise.all(keys.map((key) => this.storage.remove(key)));
    return ok(undefined);
  }
}
