import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { err, ok, type Result } from '../../../shared/result';
import { Property } from '../entities/property.entity';

export type PropertyNotFound = { code: 'PROPERTY_NOT_FOUND' };

@Injectable()
export class GetPropertyUseCase {
  constructor(
    @InjectRepository(Property)
    private readonly properties: Repository<Property>,
  ) {}

  /**
   * Le filtre sur `ownerId` fait partie de la requête : le bien d'un autre
   * propriétaire est indiscernable d'un bien inexistant (pas de fuite d'IDs).
   */
  async execute(
    ownerId: string,
    propertyId: string,
  ): Promise<Result<Property, PropertyNotFound>> {
    const property = await this.properties.findOne({
      where: { id: propertyId, ownerId },
    });

    return property === null
      ? err({ code: 'PROPERTY_NOT_FOUND' })
      : ok(property);
  }
}
