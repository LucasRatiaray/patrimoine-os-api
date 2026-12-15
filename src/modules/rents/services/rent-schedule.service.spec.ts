import type { Repository } from 'typeorm';
import { Lease } from '../../leases/entities/lease.entity';
import type { RentPayment } from '../entities/rent-payment.entity';
import { expectedRents, RentScheduleService } from './rent-schedule.service';

const lease = (fields: Partial<Lease> = {}): Lease =>
  Object.assign(new Lease(), {
    id: 'lease-1',
    ownerId: 'owner-1',
    startDate: '2026-01-01',
    endDate: null,
    terminatedAt: null,
    monthlyRent: 750,
    charges: 50,
    ...fields,
  });

const periods = (l: Lease, today: string) =>
  expectedRents(l, today).map((rent) => rent.periodStart);

describe('expectedRents', () => {
  it('produit une échéance par mois, charges comprises, mois en cours inclus', () => {
    const rents = expectedRents(lease(), '2026-03-02');

    expect(rents).toHaveLength(3);
    expect(rents[2]).toEqual({
      ownerId: 'owner-1',
      leaseId: 'lease-1',
      periodStart: '2026-03-01',
      dueDate: '2026-03-05',
      amount: 800,
    });
  });

  it('ne réclame pas le premier loyer avant l’entrée dans les lieux', () => {
    const rents = expectedRents(
      lease({ startDate: '2026-01-20' }),
      '2026-02-10',
    );

    expect(rents.map((rent) => rent.dueDate)).toEqual([
      '2026-01-20',
      '2026-02-05',
    ]);
  });

  it('s’arrête à la résiliation ou à la fin du bail', () => {
    expect(
      periods(lease({ terminatedAt: '2026-02-15' }), '2026-06-01'),
    ).toEqual(['2026-01-01', '2026-02-01']);
    expect(periods(lease({ endDate: '2026-01-31' }), '2026-06-01')).toEqual([
      '2026-01-01',
    ]);
  });

  it('passe à l’année suivante', () => {
    expect(periods(lease({ startDate: '2025-12-01' }), '2026-01-15')).toEqual([
      '2025-12-01',
      '2026-01-01',
    ]);
  });

  it('ne produit rien pour un bail futur', () => {
    expect(periods(lease({ startDate: '2026-07-01' }), '2026-06-15')).toEqual(
      [],
    );
  });
});

describe('RentScheduleService', () => {
  function setup(leases: Lease[]) {
    const builder = {
      insert: jest.fn().mockReturnThis(),
      into: jest.fn().mockReturnThis(),
      values: jest.fn().mockReturnThis(),
      orIgnore: jest.fn().mockReturnThis(),
      execute: jest.fn().mockResolvedValue(undefined),
    };
    const createQueryBuilder = jest.fn(() => builder);
    const service = new RentScheduleService(
      {
        find: jest.fn().mockResolvedValue(leases),
      } as unknown as Repository<Lease>,
      { createQueryBuilder } as unknown as Repository<RentPayment>,
    );
    return { service, builder, createQueryBuilder };
  }

  it('insère les échéances sans écraser celles qui existent déjà', async () => {
    const { service, builder } = setup([lease()]);

    await service.syncForOwner('owner-1', '2026-02-10');

    expect(builder.values).toHaveBeenCalledWith([
      expect.objectContaining({ periodStart: '2026-01-01' }),
      expect.objectContaining({ periodStart: '2026-02-01' }),
    ]);
    expect(builder.orIgnore).toHaveBeenCalledTimes(1);
    expect(builder.execute).toHaveBeenCalledTimes(1);
  });

  it('n’écrit rien sans bail', async () => {
    const { service, createQueryBuilder } = setup([]);
    await service.syncForOwner('owner-1', '2026-02-10');
    expect(createQueryBuilder).not.toHaveBeenCalled();
  });
});
