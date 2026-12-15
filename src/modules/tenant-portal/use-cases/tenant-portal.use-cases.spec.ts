import type { Repository } from 'typeorm';
import { Lease } from '../../leases/entities/lease.entity';
import type { RentPayment } from '../../rents/entities/rent-payment.entity';
import type { RentReminder } from '../../rents/entities/rent-reminder.entity';
import type { RentScheduleService } from '../../rents/services/rent-schedule.service';
import type { Tenant } from '../../tenants/entities/tenant.entity';
import type { User } from '../../users/entities/user.entity';
import { TenantAccountResolver } from '../services/tenant-account.resolver';
import {
  GetPortalOverviewUseCase,
  ListPortalRemindersUseCase,
  ListPortalRentsUseCase,
  PortalLeasesReader,
} from './tenant-portal.use-cases';

const user = {
  id: 'user-1',
  firstName: 'Alice',
  lastName: 'Compte',
  email: 'alice@example.com',
  phoneNumber: '0600000000',
};

const lease = (fields: Partial<Lease>): Lease =>
  Object.assign(new Lease(), {
    id: 'lease-1',
    ownerId: 'owner-1',
    startDate: '2026-01-01',
    endDate: null,
    terminatedAt: null,
    ...fields,
  });

const accountsWith = (resolved: unknown) =>
  ({
    resolve: jest.fn().mockResolvedValue(resolved),
  }) as unknown as TenantAccountResolver;
const readerWith = (leases: Lease[]) =>
  ({
    forTenants: jest.fn().mockResolvedValue(leases),
  }) as unknown as PortalLeasesReader;

describe('TenantAccountResolver', () => {
  function setup(found: object | null) {
    const find = jest.fn().mockResolvedValue([{ id: 'ten-1' }]);
    const resolver = new TenantAccountResolver(
      {
        findOne: () => Promise.resolve(found),
      } as unknown as Repository<User>,
      { find } as unknown as Repository<Tenant>,
    );
    return { resolver, find };
  }

  it('relie les fiches locataire par l’e-mail vérifié du compte', async () => {
    const { resolver, find } = setup({
      ...user,
      email: 'Alice@Example.com',
      isEmailVerified: () => true,
    });
    const account = await resolver.resolve('user-1');

    expect(account?.tenants).toEqual([{ id: 'ten-1' }]);
    expect(find).toHaveBeenCalledWith(
      expect.objectContaining({ where: { email: 'alice@example.com' } }),
    );
  });

  it('ne relie rien tant que l’e-mail n’est pas vérifié', async () => {
    const { resolver, find } = setup({ ...user, isEmailVerified: () => false });
    expect(await resolver.resolve('user-1')).toBeNull();
    expect(find).not.toHaveBeenCalled();
  });
});

describe('PortalLeasesReader', () => {
  it('n’interroge pas la base sans fiche locataire', async () => {
    const find = jest.fn();
    const reader = new PortalLeasesReader({
      find,
    } as unknown as Repository<Lease>);
    expect(await reader.forTenants([])).toEqual([]);
    expect(find).not.toHaveBeenCalled();
  });
});

describe('GetPortalOverviewUseCase', () => {
  it('préfère les coordonnées du bailleur et affiche le bail en cours d’abord', async () => {
    const useCase = new GetPortalOverviewUseCase(
      accountsWith({
        user,
        tenants: [
          {
            id: 'ten-1',
            firstName: 'Alice',
            lastName: 'Martin',
            phone: '0611111111',
          },
        ],
      }),
      readerWith([
        lease({ id: 'ancien', terminatedAt: '2025-12-31' }),
        lease({ id: 'actuel' }),
      ]),
    );
    const overview = await useCase.execute('user-1');

    expect(overview?.linked).toBe(true);
    expect(overview?.profile).toEqual({
      firstName: 'Alice',
      lastName: 'Martin',
      email: 'alice@example.com',
      phone: '0611111111',
    });
    expect(overview?.leases.map((l) => [l.leaseId, l.status])).toEqual([
      ['actuel', 'active'],
      ['ancien', 'ended'],
    ]);
  });

  it('utilise le compte quand aucun bailleur n’a créé de fiche', async () => {
    const useCase = new GetPortalOverviewUseCase(
      accountsWith({ user, tenants: [] }),
      readerWith([]),
    );
    expect(await useCase.execute('user-1')).toMatchObject({
      linked: false,
      profile: { lastName: 'Compte', phone: '0600000000' },
      leases: [],
    });
  });

  it('renvoie null pour un compte non vérifié', async () => {
    const useCase = new GetPortalOverviewUseCase(
      accountsWith(null),
      readerWith([]),
    );
    expect(await useCase.execute('user-1')).toBeNull();
  });
});

describe('loyers et relances du locataire', () => {
  function setup(leases: Lease[], rents: object[] = []) {
    const syncForOwner = jest.fn().mockResolvedValue(undefined);
    const find = jest.fn().mockResolvedValue(rents);
    const useCase = new ListPortalRentsUseCase(
      accountsWith({ user, tenants: [{ id: 'ten-1' }] }),
      readerWith(leases),
      { syncForOwner } as unknown as RentScheduleService,
      { find } as unknown as Repository<RentPayment>,
    );
    return { useCase, syncForOwner, find };
  }

  it('met à jour les échéances une seule fois par bailleur', async () => {
    const { useCase, syncForOwner } = setup([
      lease({ id: 'a' }),
      lease({ id: 'b' }),
      lease({ id: 'c', ownerId: 'owner-2' }),
    ]);
    await useCase.execute('user-1', '2026-06-20');
    expect(syncForOwner.mock.calls).toEqual([
      ['owner-1', '2026-06-20'],
      ['owner-2', '2026-06-20'],
    ]);
  });

  it('ne lit aucun loyer sans bail', async () => {
    const { useCase, find } = setup([]);
    expect(await useCase.execute('user-1')).toEqual([]);
    expect(find).not.toHaveBeenCalled();
  });

  it('ne lit aucune relance sans loyer', async () => {
    const find = jest.fn().mockResolvedValue([{ id: 'rem-1' }]);
    const reminders = { find } as unknown as Repository<RentReminder>;

    expect(
      await new ListPortalRemindersUseCase(
        setup([]).useCase,
        reminders,
      ).execute('user-1'),
    ).toEqual([]);
    expect(find).not.toHaveBeenCalled();

    expect(
      await new ListPortalRemindersUseCase(
        setup([lease({})], [{ id: 'rent-1' }]).useCase,
        reminders,
      ).execute('user-1'),
    ).toEqual([{ id: 'rem-1' }]);
  });
});
