import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  monthLabel,
  monthStartsBetween,
  startOfMonth,
  todayInParis,
} from '../../../shared/time/calendar';
import { Lease } from '../../leases/entities/lease.entity';
import {
  Property,
  PropertyStatus,
} from '../../properties/entities/property.entity';
import {
  RentPayment,
  RentStatus,
} from '../../rents/entities/rent-payment.entity';
import { RentScheduleService } from '../../rents/services/rent-schedule.service';
import { Incident } from '../../incidents/entities/incident.entity';
import type {
  ActivityItemDto,
  OwnerSummaryDto,
  RentAlertDto,
  TopPropertyDto,
} from '../dto/owner-summary.dto';

const MAX_ALERTS = 10;
const MAX_ACTIVITY = 10;
const MAX_TOP_PROPERTIES = 5;
const OCCUPANCY_WINDOW_MONTHS = 12;

const round2 = (value: number) => Math.round(value * 100) / 100;
const fullName = (lease: Lease | undefined) =>
  lease?.tenant ? `${lease.tenant.firstName} ${lease.tenant.lastName}` : '';

/** Les 12 derniers débuts de mois, mois en cours inclus. */
function lastMonths(today: string, count: number): string[] {
  const [year, month] = today.split('-').map(Number);
  const first = new Date(Date.UTC(year, month - count, 1))
    .toISOString()
    .slice(0, 10);
  return monthStartsBetween(first, today);
}

/** Part des mois de la fenêtre pendant lesquels le bien était loué. */
function occupancyOver(window: string[], leases: Lease[]): number {
  const covered = window.filter((monthStart) =>
    leases.some((lease) => {
      const end = lease.terminatedAt ?? lease.endDate ?? '9999-12-31';
      return (
        startOfMonth(lease.startDate) <= monthStart &&
        startOfMonth(end) >= monthStart
      );
    }),
  );
  return Math.round((covered.length / window.length) * 100);
}

@Injectable()
export class GetOwnerSummaryUseCase {
  constructor(
    @InjectRepository(Property)
    private readonly properties: Repository<Property>,
    @InjectRepository(Lease)
    private readonly leases: Repository<Lease>,
    @InjectRepository(RentPayment)
    private readonly rents: Repository<RentPayment>,
    @InjectRepository(Incident)
    private readonly incidents: Repository<Incident>,
    private readonly schedule: RentScheduleService,
  ) {}

  async execute(
    ownerId: string,
    today = todayInParis(),
  ): Promise<OwnerSummaryDto> {
    await this.schedule.syncForOwner(ownerId, today);

    const [properties, leases, rents, incidents] = await Promise.all([
      this.properties.find({ where: { ownerId } }),
      this.leases.find({
        where: { ownerId },
        relations: { property: true, tenant: true },
        withDeleted: true,
      }),
      this.rents.find({
        where: { ownerId },
        relations: { lease: { property: true, tenant: true } },
        withDeleted: true,
      }),
      this.incidents.find({
        where: { ownerId },
        relations: { property: true, tenant: true },
        withDeleted: true,
      }),
    ]);

    const rented = properties.filter(
      (p) => p.status === PropertyStatus.Occupied,
    ).length;
    const overdue = rents
      .filter((rent) => {
        const status = rent.statusOn(today);
        return status === RentStatus.Late || status === RentStatus.Unpaid;
      })
      .sort((a, b) => b.daysOverdue(today) - a.daysOverdue(today));
    const thisMonth = today.slice(0, 7);

    return {
      kpis: {
        occupancyRate:
          properties.length === 0
            ? 0
            : round2((rented / properties.length) * 100),
        totalMonthlyRent: round2(
          rents
            .filter((rent) => rent.paymentDate?.startsWith(thisMonth))
            .reduce((sum, rent) => sum + (rent.amountPaid ?? 0), 0),
        ),
        overdueAmount: round2(overdue.reduce((sum, r) => sum + r.amount, 0)),
        overdueCount: new Set(overdue.map((rent) => rent.lease?.tenantId)).size,
        openIncidents: incidents.filter((incident) => !incident.isClosed())
          .length,
        totalProperties: properties.length,
        rentedProperties: rented,
      },
      alerts: overdue.slice(0, MAX_ALERTS).map((rent): RentAlertDto => ({
        id: rent.id,
        tenantName: fullName(rent.lease),
        propertyAddress: rent.lease?.property?.address ?? '',
        amount: rent.amount,
        daysOverdue: rent.daysOverdue(today),
        severity:
          rent.statusOn(today) === RentStatus.Unpaid ? 'high' : 'medium',
      })),
      recentActivity: this.recentActivity(leases, rents, incidents),
      propertySummary: {
        total: properties.length,
        rented,
        vacant: properties.filter((p) => p.status === PropertyStatus.Vacant)
          .length,
        underWorks: properties.filter(
          (p) => p.status === PropertyStatus.UnderWorks,
        ).length,
      },
      topProperties: this.topProperties(properties, leases, today),
    };
  }

  private recentActivity(
    leases: Lease[],
    rents: RentPayment[],
    incidents: Incident[],
  ): ActivityItemDto[] {
    const payments = rents
      .filter((rent) => rent.paymentDate !== null)
      .map((rent): ActivityItemDto => ({
        id: `payment-${rent.id}`,
        type: 'payment',
        description: `Loyer ${monthLabel(rent.periodStart)} reçu — ${fullName(rent.lease)}`,
        timestamp: new Date(`${rent.paymentDate}T12:00:00Z`).toISOString(),
        amount: rent.amountPaid ?? rent.amount,
      }));

    const signed = leases.map((lease): ActivityItemDto => ({
      id: `lease-${lease.id}`,
      type: 'lease',
      description: `Bail signé — ${fullName(lease)} · ${lease.property?.name ?? ''}`,
      timestamp: lease.createdAt.toISOString(),
    }));

    const terminated = leases
      .filter((lease) => lease.terminatedAt !== null)
      .map((lease): ActivityItemDto => ({
        id: `lease-end-${lease.id}`,
        type: 'lease',
        description: `Bail résilié — ${fullName(lease)} · ${lease.property?.name ?? ''}`,
        timestamp: new Date(`${lease.terminatedAt}T12:00:00Z`).toISOString(),
      }));

    const reported = incidents.map((incident): ActivityItemDto => ({
      id: `incident-${incident.id}`,
      type: 'incident',
      description: `Incident signalé — ${incident.title} · ${incident.property?.name ?? ''}`,
      timestamp: incident.createdAt.toISOString(),
    }));

    return [...payments, ...signed, ...terminated, ...reported]
      .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
      .slice(0, MAX_ACTIVITY);
  }

  private topProperties(
    properties: Property[],
    leases: Lease[],
    today: string,
  ): TopPropertyDto[] {
    const window = lastMonths(today, OCCUPANCY_WINDOW_MONTHS);

    return [...properties]
      .sort((a, b) => b.monthlyRent - a.monthlyRent)
      .slice(0, MAX_TOP_PROPERTIES)
      .map((property) => ({
        id: property.id,
        address: property.address,
        monthlyRent: property.monthlyRent,
        occupancyRate: occupancyOver(
          window,
          leases.filter((lease) => lease.propertyId === property.id),
        ),
      }));
  }
}
