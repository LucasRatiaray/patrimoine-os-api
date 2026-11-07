import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { err, ok, type Result } from '../../../shared/result';
import type { UpdatePropertyDto } from '../dto/update-property.dto';
import { Property, PropertyStatus } from '../entities/property.entity';
import { applyPropertyChanges } from './apply-property-changes';
import type { StatusManagedByLease } from './create-property.use-case';
import type { PropertyNotFound } from './get-property.use-case';

@Injectable()
export class UpdatePropertyUseCase {
  constructor(
    @InjectRepository(Property)
    private readonly properties: Repository<Property>,
  ) {}

  async execute(
    ownerId: string,
    propertyId: string,
    dto: UpdatePropertyDto,
  ): Promise<Result<Property, PropertyNotFound | StatusManagedByLease>> {
    const property = await this.properties.findOne({
      where: { id: propertyId, ownerId },
    });

    if (property === null) {
      return err({ code: 'PROPERTY_NOT_FOUND' });
    }

    // Le statut « occupé » suit les baux : il est posé à la création d'un bail
    // et levé à sa résiliation. Le renvoyer inchangé reste permis.
    const changesStatus =
      dto.status !== undefined && dto.status !== property.status;
    if (
      changesStatus &&
      (dto.status === PropertyStatus.Occupied ||
        property.status === PropertyStatus.Occupied)
    ) {
      return err({ code: 'STATUS_MANAGED_BY_LEASE' });
    }

    applyPropertyChanges(property, dto);

    return ok(await this.properties.save(property));
  }
}
