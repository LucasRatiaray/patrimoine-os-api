import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { CreatePropertyDto } from '../dto/create-property.dto';
import { Property, PropertyStatus } from '../entities/property.entity';
import { applyPropertyChanges } from './apply-property-changes';

@Injectable()
export class CreatePropertyUseCase {
  constructor(
    @InjectRepository(Property)
    private readonly properties: Repository<Property>,
  ) {}

  async execute(ownerId: string, dto: CreatePropertyDto): Promise<Property> {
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

    return this.properties.save(property);
  }
}
