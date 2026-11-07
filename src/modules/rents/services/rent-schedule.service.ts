import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  dayOfMonth,
  monthStartsBetween,
  startOfMonth,
  todayInParis,
} from '../../../shared/time/calendar';
import { Lease } from '../../leases/entities/lease.entity';
import { RentPayment } from '../entities/rent-payment.entity';

/** Jour d'exigibilité du loyer dans le mois. */
export const RENT_DUE_DAY = 5;

type ScheduledRent = Pick<
  RentPayment,
  'ownerId' | 'leaseId' | 'periodStart' | 'dueDate' | 'amount'
>;

/**
 * Échéances attendues pour un bail, jusqu'au mois en cours inclus. Le bail
 * cesse de produire des échéances après sa résiliation ou sa date de fin.
 */
export function expectedRents(lease: Lease, today: string): ScheduledRent[] {
  const lastDay = [today, lease.terminatedAt, lease.endDate]
    .filter((date): date is string => date !== null)
    .reduce((min, date) => (date < min ? date : min));

  if (lastDay < lease.startDate) {
    return [];
  }

  return monthStartsBetween(lease.startDate, lastDay).map((periodStart) => {
    const regularDueDate = dayOfMonth(periodStart, RENT_DUE_DAY);
    // Premier mois : pas d'échéance avant l'entrée dans les lieux.
    const dueDate =
      periodStart === startOfMonth(lease.startDate) &&
      lease.startDate > regularDueDate
        ? lease.startDate
        : regularDueDate;

    return {
      ownerId: lease.ownerId,
      leaseId: lease.id,
      periodStart,
      dueDate,
      amount: lease.monthlyRent + lease.charges,
    };
  });
}

/**
 * Matérialise à la demande les échéances manquantes d'un propriétaire. Évite
 * une tâche planifiée : chaque lecture des loyers commence par cette
 * synchronisation, idempotente grâce à l'index unique (bail, mois).
 */
@Injectable()
export class RentScheduleService {
  constructor(
    @InjectRepository(Lease)
    private readonly leases: Repository<Lease>,
    @InjectRepository(RentPayment)
    private readonly rents: Repository<RentPayment>,
  ) {}

  async syncForOwner(ownerId: string, today = todayInParis()): Promise<void> {
    const leases = await this.leases.find({ where: { ownerId } });
    const expected = leases.flatMap((lease) => expectedRents(lease, today));

    if (expected.length === 0) {
      return;
    }

    await this.rents
      .createQueryBuilder()
      .insert()
      .into(RentPayment)
      .values(expected)
      .orIgnore()
      .execute();
  }
}
