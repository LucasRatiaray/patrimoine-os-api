import { DataSource, QueryFailedError } from 'typeorm';
import {
  Property,
  PropertyStatus,
} from '../../properties/entities/property.entity';
import { Tenant } from '../../tenants/entities/tenant.entity';
import type { CreateLeaseDto } from '../dto/create-lease.dto';
import { Lease } from '../entities/lease.entity';
import { CreateLeaseUseCase } from './create-lease.use-case';
import { TerminateLeaseUseCase } from './terminate-lease.use-case';

type ManagerMock = {
  findOne: jest.Mock;
  exists: jest.Mock;
  create: jest.Mock;
  save: jest.Mock;
  delete: jest.Mock;
};

function makeManager(): ManagerMock {
  return {
    findOne: jest.fn(),
    exists: jest.fn().mockResolvedValue(false),
    create: jest.fn((_entity: unknown, fields: object) =>
      Object.assign(new Lease(), fields),
    ),
    save: jest.fn((entity: unknown) => Promise.resolve(entity)),
    delete: jest.fn().mockResolvedValue({ affected: 0 }),
  };
}

/** Une DataSource dont `transaction` exécute le callback avec le manager simulé. */
function dataSourceFor(manager: ManagerMock): DataSource {
  return {
    transaction: (work: (m: ManagerMock) => Promise<unknown>) => work(manager),
  } as unknown as DataSource;
}

function property(fields: Partial<Property> = {}): Property {
  return Object.assign(new Property(), {
    id: 'prop-1',
    ownerId: 'owner-1',
    name: 'T2 Lyon',
    address: '1 rue X',
    status: PropertyStatus.Vacant,
    monthlyRent: 700,
    charges: 40,
    deposit: 700,
    ...fields,
  });
}

function tenant(): Tenant {
  return Object.assign(new Tenant(), {
    id: 'ten-1',
    ownerId: 'owner-1',
    firstName: 'Alice',
    lastName: 'Martin',
  });
}

/** Simule `findOne(Entity, …)` en renvoyant la valeur prévue pour chaque entité. */
function stubFindOne(
  manager: ManagerMock,
  rows: {
    property?: Property | null;
    tenant?: Tenant | null;
    lease?: Lease | null;
  },
) {
  manager.findOne.mockImplementation((entity: unknown) => {
    if (entity === Property) return Promise.resolve(rows.property ?? null);
    if (entity === Tenant) return Promise.resolve(rows.tenant ?? null);
    if (entity === Lease) return Promise.resolve(rows.lease ?? null);
    return Promise.resolve(null);
  });
}

const dto: CreateLeaseDto = {
  propertyId: 'prop-1',
  tenantId: 'ten-1',
  monthlyRent: 850,
  charges: 60,
  deposit: 850,
  leaseStart: '2026-01-15',
  leaseEnd: '2027-01-14',
  leaseDuration: '1 an (meublé)',
};

describe('CreateLeaseUseCase', () => {
  it('crée le bail et passe le bien « occupé » aux conditions du bail', async () => {
    const manager = makeManager();
    const prop = property();
    stubFindOne(manager, { property: prop, tenant: tenant() });
    const useCase = new CreateLeaseUseCase(dataSourceFor(manager));

    const result = await useCase.execute('owner-1', dto);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toMatchObject({
        ownerId: 'owner-1',
        propertyId: 'prop-1',
        tenantId: 'ten-1',
        startDate: '2026-01-15',
        endDate: '2027-01-14',
        terminatedAt: null,
      });
    }
    expect(prop).toMatchObject({
      status: PropertyStatus.Occupied,
      monthlyRent: 850,
      charges: 60,
      deposit: 850,
    });
    expect(manager.save).toHaveBeenCalledWith(prop);
  });

  it('verrouille le bien et le cherche parmi ceux du propriétaire', async () => {
    const manager = makeManager();
    stubFindOne(manager, { property: null });
    const useCase = new CreateLeaseUseCase(dataSourceFor(manager));

    const result = await useCase.execute('owner-2', dto);

    expect(manager.findOne).toHaveBeenCalledWith(Property, {
      where: { id: 'prop-1', ownerId: 'owner-2' },
      lock: { mode: 'pessimistic_write' },
    });
    expect(result).toEqual({
      ok: false,
      error: { code: 'PROPERTY_NOT_FOUND' },
    });
  });

  it('refuse un locataire inconnu', async () => {
    const manager = makeManager();
    stubFindOne(manager, { property: property(), tenant: null });
    const useCase = new CreateLeaseUseCase(dataSourceFor(manager));

    const result = await useCase.execute('owner-1', dto);

    expect(result).toEqual({ ok: false, error: { code: 'TENANT_NOT_FOUND' } });
  });

  it('refuse un bien déjà loué', async () => {
    const manager = makeManager();
    stubFindOne(manager, { property: property(), tenant: tenant() });
    manager.exists.mockResolvedValueOnce(true);
    const useCase = new CreateLeaseUseCase(dataSourceFor(manager));

    const result = await useCase.execute('owner-1', dto);

    expect(result).toEqual({
      ok: false,
      error: { code: 'PROPERTY_ALREADY_LEASED' },
    });
    expect(manager.save).not.toHaveBeenCalled();
  });

  it('refuse un locataire qui a déjà un bail en cours', async () => {
    const manager = makeManager();
    stubFindOne(manager, { property: property(), tenant: tenant() });
    manager.exists.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const useCase = new CreateLeaseUseCase(dataSourceFor(manager));

    const result = await useCase.execute('owner-1', dto);

    expect(result).toEqual({
      ok: false,
      error: { code: 'TENANT_ALREADY_HAS_LEASE' },
    });
  });

  it('refuse une fin de bail antérieure au début, sans ouvrir de transaction', async () => {
    const manager = makeManager();
    const useCase = new CreateLeaseUseCase(dataSourceFor(manager));

    const result = await useCase.execute('owner-1', {
      ...dto,
      leaseEnd: '2025-12-31',
    });

    expect(result).toEqual({ ok: false, error: { code: 'INVALID_DATES' } });
    expect(manager.findOne).not.toHaveBeenCalled();
  });

  it('traduit une violation d’index unique concurrente en conflit métier', async () => {
    const manager = makeManager();
    stubFindOne(manager, { property: property(), tenant: tenant() });
    manager.save.mockRejectedValueOnce(
      new QueryFailedError('INSERT', [], {
        code: '23505',
        constraint: 'UQ_leases_active_tenant',
      } as unknown as Error),
    );
    const useCase = new CreateLeaseUseCase(dataSourceFor(manager));

    const result = await useCase.execute('owner-1', dto);

    expect(result).toEqual({
      ok: false,
      error: { code: 'TENANT_ALREADY_HAS_LEASE' },
    });
  });
});

describe('TerminateLeaseUseCase', () => {
  function activeLease(): Lease {
    return Object.assign(new Lease(), {
      id: 'lease-1',
      ownerId: 'owner-1',
      propertyId: 'prop-1',
      startDate: '2026-01-15',
      terminatedAt: null,
    });
  }

  it('résilie le bail et libère le bien', async () => {
    const manager = makeManager();
    const prop = property({ status: PropertyStatus.Occupied });
    stubFindOne(manager, { lease: activeLease(), property: prop });
    const useCase = new TerminateLeaseUseCase(dataSourceFor(manager));

    const result = await useCase.execute('owner-1', 'lease-1', '2026-06-30');

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.terminatedAt).toBe('2026-06-30');
      expect(result.value.isActive()).toBe(false);
    }
    expect(prop.status).toBe(PropertyStatus.Vacant);
  });

  it('laisse un bien passé en travaux dans cet état', async () => {
    const manager = makeManager();
    const prop = property({ status: PropertyStatus.UnderWorks });
    stubFindOne(manager, { lease: activeLease(), property: prop });
    const useCase = new TerminateLeaseUseCase(dataSourceFor(manager));

    await useCase.execute('owner-1', 'lease-1', '2026-06-30');

    expect(prop.status).toBe(PropertyStatus.UnderWorks);
  });

  it('refuse un bail déjà résilié', async () => {
    const manager = makeManager();
    stubFindOne(manager, {
      lease: Object.assign(activeLease(), { terminatedAt: '2026-03-01' }),
    });
    const useCase = new TerminateLeaseUseCase(dataSourceFor(manager));

    const result = await useCase.execute('owner-1', 'lease-1', '2026-06-30');

    expect(result).toEqual({
      ok: false,
      error: { code: 'LEASE_ALREADY_TERMINATED' },
    });
  });

  it('refuse une date de fin antérieure au début du bail', async () => {
    const manager = makeManager();
    stubFindOne(manager, { lease: activeLease() });
    const useCase = new TerminateLeaseUseCase(dataSourceFor(manager));

    const result = await useCase.execute('owner-1', 'lease-1', '2025-01-01');

    expect(result).toEqual({ ok: false, error: { code: 'INVALID_DATES' } });
    expect(manager.save).not.toHaveBeenCalled();
  });

  it('signale un bail introuvable ou appartenant à un autre', async () => {
    const manager = makeManager();
    stubFindOne(manager, { lease: null });
    const useCase = new TerminateLeaseUseCase(dataSourceFor(manager));

    const result = await useCase.execute('owner-2', 'lease-1', '2026-06-30');

    expect(result).toEqual({ ok: false, error: { code: 'LEASE_NOT_FOUND' } });
  });
});
