import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { err, ok, type Result } from '../../../shared/result';
import { Property } from '../entities/property.entity';
import type { PropertyNotFound } from './get-property.use-case';

@Injectable()
export class DeletePropertyUseCase {
  constructor(
    @InjectRepository(Property)
    private readonly properties: Repository<Property>,
  ) {}

  /**
   * Suppression logique : les baux et quittances rattachés au bien devront
   * rester consultables (obligations comptables du bailleur).
   */
  async execute(
    ownerId: string,
    propertyId: string,
  ): Promise<Result<void, PropertyNotFound>> {
    const { affected } = await this.properties.softDelete({
      id: propertyId,
      ownerId,
    });

    return affected ? ok(undefined) : err({ code: 'PROPERTY_NOT_FOUND' });
  }
}
