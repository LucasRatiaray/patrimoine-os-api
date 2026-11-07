import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { err, ok, type Result } from '../../../shared/result';
import type { CreatePropertyDto } from '../dto/create-property.dto';
import { Property, PropertyStatus } from '../entities/property.entity';
import { applyPropertyChanges } from './apply-property-changes';

/** « Occupé » découle d'un bail en cours : il ne se pose ni ne se retire à la main. */
export type StatusManagedByLease = { code: 'STATUS_MANAGED_BY_LEASE' };

@Injectable()
export class CreatePropertyUseCase {
  constructor(
    @InjectRepository(Property)
    private readonly properties: Repository<Property>,
  ) {}

  async execute(
    ownerId: string,
    dto: CreatePropertyDto,
  ): Promise<Result<Property, StatusManagedByLease>> {
    if (dto.status === PropertyStatus.Occupied) {
      return err({ code: 'STATUS_MANAGED_BY_LEASE' });
    }

    const property = this.properties.create({
      ownerId,
      status: PropertyStatus.Vacant,
      charges: 0,
      deposit: 0,
      dpe: '',
      description: '',
      imageUrl: null,
      photos: [],
      latitude: null,
      longitude: null,
    });

    applyPropertyChanges(property, dto);

    // Vignette par défaut : la première photo si aucune n'est désignée.
    if (property.imageUrl === null && property.photos.length > 0) {
      property.imageUrl = property.photos[0];
    }

    return ok(await this.properties.save(property));
  }
}
