import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { err, ok, type Result } from '../../../shared/result';
import type { UpdatePropertyDto } from '../dto/update-property.dto';
import { Property } from '../entities/property.entity';
import { applyPropertyChanges } from './apply-property-changes';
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
  ): Promise<Result<Property, PropertyNotFound>> {
    const property = await this.properties.findOne({
      where: { id: propertyId, ownerId },
    });

    if (property === null) {
      return err({ code: 'PROPERTY_NOT_FOUND' });
    }

    applyPropertyChanges(property, dto);

    return ok(await this.properties.save(property));
  }
}
