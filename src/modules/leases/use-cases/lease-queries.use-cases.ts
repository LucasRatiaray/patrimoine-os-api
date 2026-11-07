import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Not, Repository, type FindOptionsWhere } from 'typeorm';
import { err, ok, type Result } from '../../../shared/result';
import type { ListLeasesQueryDto } from '../dto/list-leases-query.dto';
import { Lease } from '../entities/lease.entity';

const WITH_PARTIES = { property: true, tenant: true } as const;

@Injectable()
export class ListLeasesUseCase {
  constructor(
    @InjectRepository(Lease)
    private readonly leases: Repository<Lease>,
  ) {}

  async execute(ownerId: string, query: ListLeasesQueryDto): Promise<Lease[]> {
    const where: FindOptionsWhere<Lease> = { ownerId };

    if (query.propertyId) where.propertyId = query.propertyId;
    if (query.tenantId) where.tenantId = query.tenantId;
    if (query.status === 'active') where.terminatedAt = IsNull();
    if (query.status === 'ended') where.terminatedAt = Not(IsNull());

    return this.leases.find({
      where,
      relations: WITH_PARTIES,
      // Les baux passés restent lisibles même si le bien ou le locataire
      // a été supprimé (logiquement) depuis.
      withDeleted: true,
      order: { startDate: 'DESC', id: 'ASC' },
    });
  }
}

@Injectable()
export class GetLeaseUseCase {
  constructor(
    @InjectRepository(Lease)
    private readonly leases: Repository<Lease>,
  ) {}

  async execute(
    ownerId: string,
    leaseId: string,
  ): Promise<Result<Lease, { code: 'LEASE_NOT_FOUND' }>> {
    const lease = await this.leases.findOne({
      where: { id: leaseId, ownerId },
      relations: WITH_PARTIES,
      withDeleted: true,
    });

    return lease === null ? err({ code: 'LEASE_NOT_FOUND' }) : ok(lease);
  }
}
