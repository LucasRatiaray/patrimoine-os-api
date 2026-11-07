import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Lease } from '../../leases/entities/lease.entity';

/** Charge en une requête les baux (avec leur bien) d'un ensemble de locataires. */
@Injectable()
export class TenantLeasesReader {
  constructor(
    @InjectRepository(Lease)
    private readonly leases: Repository<Lease>,
  ) {}

  async byTenant(tenantIds: string[]): Promise<Map<string, Lease[]>> {
    const grouped = new Map<string, Lease[]>(tenantIds.map((id) => [id, []]));

    if (tenantIds.length === 0) {
      return grouped;
    }

    const leases = await this.leases.find({
      where: { tenantId: In(tenantIds) },
      relations: { property: true },
      // L'historique doit survivre à la suppression (logique) d'un bien.
      withDeleted: true,
      order: { startDate: 'DESC' },
    });

    for (const lease of leases) {
      grouped.get(lease.tenantId)?.push(lease);
    }

    return grouped;
  }
}
