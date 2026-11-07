import { FindOperator, Repository } from 'typeorm';
import { Lease } from '../leases/entities/lease.entity';
import { Property } from '../properties/entities/property.entity';
import { TenantResponseDto } from './dto/tenant-response.dto';
import { Tenant } from './entities/tenant.entity';
import { TenantLeasesReader } from './use-cases/tenant-leases.reader';
import {
  DeleteTenantUseCase,
  ListTenantsUseCase,
} from './use-cases/tenant.use-cases';

function tenant(): Tenant {
  return Object.assign(new Tenant(), {
    id: 'ten-1',
    ownerId: 'owner-1',
    firstName: 'Alice',
    lastName: 'Martin',
    email: 'alice@example.test',
    phone: '0612345678',
  });
}

function lease(fields: Partial<Lease>): Lease {
  return Object.assign(new Lease(), {
    id: 'lease-x',
    tenantId: 'ten-1',
    propertyId: 'prop-1',
    property: Object.assign(new Property(), {
      name: 'T2 Lyon',
      address: '1 rue X, Lyon',
    }),
    monthlyRent: 700,
    charges: 40,
    deposit: 700,
    startDate: '2026-01-01',
    endDate: null,
    durationLabel: '3 ans (vide)',
    terminatedAt: null,
    ...fields,
  });
}

function readerReturning(leases: Lease[]): TenantLeasesReader {
  return {
    byTenant: jest.fn((ids: string[]) =>
      Promise.resolve(
        new Map(ids.map((id) => [id, leases.filter((l) => l.tenantId === id)])),
      ),
    ),
  } as unknown as TenantLeasesReader;
}

describe('TenantResponseDto', () => {
  it('expose le bail en cours et l’historique au format du front', () => {
    const dto = TenantResponseDto.fromEntity(tenant(), [
      lease({
        id: 'old-1',
        startDate: '2023-01-01',
        terminatedAt: '2023-12-31',
      }),
      lease({ id: 'current', startDate: '2026-01-01' }),
      lease({
        id: 'old-2',
        startDate: '2024-06-01',
        terminatedAt: '2025-05-31',
      }),
    ]);

    expect(dto.status).toBe('active');
    expect(dto.activeLease).toMatchObject({
      leaseId: 'current',
      propertyName: 'T2 Lyon',
      propertyAddress: '1 rue X, Lyon',
      monthlyRent: 700,
      leaseStart: '2026-01-01',
      leaseDuration: '3 ans (vide)',
    });
    // Historique du plus récent au plus ancien, avec la date de fin effective.
    expect(dto.previousLeases.map((l) => [l.leaseId, l.leaseEnd])).toEqual([
      ['old-2', '2025-05-31'],
      ['old-1', '2023-12-31'],
    ]);
  });

  it('marque « inactive » un locataire sans bail en cours', () => {
    const dto = TenantResponseDto.fromEntity(tenant(), []);

    expect(dto.status).toBe('inactive');
    expect(dto.activeLease).toBeUndefined();
    expect(dto.previousLeases).toEqual([]);
  });
});

describe('ListTenantsUseCase', () => {
  it('cherche sur prénom, nom ou e-mail, toujours chez le même propriétaire', async () => {
    const find = jest
      .fn<Promise<Tenant[]>, [{ where: Array<Record<string, unknown>> }]>()
      .mockResolvedValue([]);
    const useCase = new ListTenantsUseCase(
      { find } as unknown as Repository<Tenant>,
      readerReturning([]),
    );

    await useCase.execute('owner-1', 'mar');

    const { where } = find.mock.calls[0][0];
    expect(where).toHaveLength(3);
    for (const clause of where) {
      expect(clause.ownerId).toBe('owner-1');
      const [operator] = Object.values(clause).filter(
        (v) => v instanceof FindOperator,
      ) as FindOperator<string>[];
      expect(operator.value).toBe('%mar%');
    }
  });
});

describe('DeleteTenantUseCase', () => {
  function setup(leases: Lease[]) {
    const tenants = {
      findOne: jest.fn().mockResolvedValue(tenant()),
      softDelete: jest.fn().mockResolvedValue({ affected: 1 }),
    };
    const useCase = new DeleteTenantUseCase(
      tenants as unknown as Repository<Tenant>,
      readerReturning(leases),
    );
    return { tenants, useCase };
  }

  it('refuse de supprimer un locataire qui a un bail en cours', async () => {
    const { tenants, useCase } = setup([lease({})]);

    const result = await useCase.execute('owner-1', 'ten-1');

    expect(result).toEqual({
      ok: false,
      error: { code: 'TENANT_HAS_ACTIVE_LEASE' },
    });
    expect(tenants.softDelete).not.toHaveBeenCalled();
  });

  it('supprime logiquement un locataire dont les baux sont terminés', async () => {
    const { tenants, useCase } = setup([lease({ terminatedAt: '2025-12-31' })]);

    const result = await useCase.execute('owner-1', 'ten-1');

    expect(result.ok).toBe(true);
    expect(tenants.softDelete).toHaveBeenCalledWith({
      id: 'ten-1',
      ownerId: 'owner-1',
    });
  });
});
