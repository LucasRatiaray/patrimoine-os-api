import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Repository } from 'typeorm';
import { Lease } from '../../leases/entities/lease.entity';

/** Bail en cours (avec son locataire) de chaque bien demandé. */
@Injectable()
export class ActiveLeaseReader {
  constructor(
    @InjectRepository(Lease)
    private readonly leases: Repository<Lease>,
  ) {}

  async byProperty(propertyIds: string[]): Promise<Map<string, Lease>> {
    if (propertyIds.length === 0) {
      return new Map();
    }

    const leases = await this.leases.find({
      where: { propertyId: In(propertyIds), terminatedAt: IsNull() },
      relations: { tenant: true },
      withDeleted: true,
    });

    return new Map(leases.map((lease) => [lease.propertyId, lease]));
  }
}
