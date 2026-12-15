import { PropertyStatus } from '../../properties/entities/property.entity';
import { RentPayment } from '../../rents/entities/rent-payment.entity';
import { GetAdminOverviewUseCase } from './admin-overview.use-case';

const now = new Date('2026-12-15T10:00:00Z');

const rent = (fields: Partial<RentPayment>) =>
  Object.assign(new RentPayment(), {
    amount: 600,
    amountPaid: null,
    paymentDate: null,
    ...fields,
  });

function setup({
  counts,
  signups = [],
  rents = [],
  databaseUp = true,
}: {
  counts?: Record<string, string>;
  signups?: { month: string; owners: string; tenants: string }[];
  rents?: RentPayment[];
  databaseUp?: boolean;
} = {}) {
  const query = {
    select: jest.fn().mockReturnThis(),
    addSelect: jest.fn().mockReturnThis(),
    setParameters: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    groupBy: jest.fn().mockReturnThis(),
    getRawOne: jest.fn().mockResolvedValue(counts),
    getRawMany: jest.fn().mockResolvedValue(signups),
  };
  const repository = (methods: object) => methods as never;
  return new GetAdminOverviewUseCase(
    repository({
      query: jest.fn(() =>
        databaseUp ? Promise.resolve([]) : Promise.reject(new Error('coupée')),
      ),
    }),
    repository({ get: () => 'production' }),
    repository({ createQueryBuilder: () => query }),
    repository({
      find: () =>
        Promise.resolve([
          { status: PropertyStatus.Vacant, listed: true },
          { status: PropertyStatus.Occupied, listed: false },
          { status: PropertyStatus.Occupied, listed: false },
        ]),
    }),
    repository({ count: () => Promise.resolve(2) }),
    repository({ find: () => Promise.resolve(rents) }),
    repository({ count: () => Promise.resolve(4) }),
    repository({ count: () => Promise.resolve(5) }),
  );
}

describe('GetAdminOverviewUseCase', () => {
  it('convertit les comptes en pourcentages', async () => {
    const { users } = await setup({
      counts: { total: '3', owners: '2', verified: '2', twoFactor: '1' },
    }).execute(now);
    expect(users).toMatchObject({
      total: 3,
      owners: 2,
      verifiedRate: 67,
      twoFactorRate: 33,
      locked: 0,
    });
  });

  it('ne divise pas par zéro sur une plateforme vide', async () => {
    const { users } = await setup().execute(now);
    expect(users).toMatchObject({ total: 0, verifiedRate: 0 });
  });

  it('montre six mois d’inscriptions, mois vides compris', async () => {
    const { signups } = await setup({
      signups: [{ month: '2026-11', owners: '2', tenants: '5' }],
    }).execute(now);
    expect(signups.map((s) => s.month)).toEqual([
      '2026-07',
      '2026-08',
      '2026-09',
      '2026-10',
      '2026-11',
      '2026-12',
    ]);
    expect(signups[4]).toMatchObject({ owners: 2, tenants: 5 });
    expect(signups[5]).toMatchObject({ owners: 0, tenants: 0 });
  });

  it('calcule les loyers encaissés ce mois-ci et les retards', async () => {
    const { activity } = await setup({
      rents: [
        rent({
          dueDate: '2026-12-05',
          paymentDate: '2026-12-04',
          amountPaid: 600.1,
        }),
        rent({
          dueDate: '2026-11-05',
          paymentDate: '2026-12-01',
          amountPaid: 600.2,
        }),
        rent({
          dueDate: '2026-11-05',
          paymentDate: '2026-11-04',
          amountPaid: 600,
        }),
        rent({ dueDate: '2026-12-05' }),
        rent({ dueDate: '2026-12-20' }),
      ],
    }).execute(now);
    expect(activity).toEqual({
      properties: 3,
      vacantProperties: 1,
      occupiedProperties: 2,
      propertiesUnderWorks: 0,
      listedProperties: 1,
      activeLeases: 2,
      rentsCollectedThisMonth: 1200.3,
      overdueRents: 1,
      overdueAmount: 600,
      openIncidents: 4,
      pendingApplications: 5,
    });
  });

  it('signale une base injoignable au lieu d’échouer', async () => {
    expect((await setup().execute(now)).system).toMatchObject({
      database: 'up',
      environment: 'production',
      checkedAt: now.toISOString(),
    });
    expect(
      (await setup({ databaseUp: false }).execute(now)).system,
    ).toMatchObject({ database: 'down', databaseLatencyMs: null });
  });
});
