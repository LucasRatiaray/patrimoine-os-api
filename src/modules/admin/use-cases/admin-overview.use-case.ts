import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, IsNull, Repository } from 'typeorm';
import {
  monthLabel,
  monthStartsBetween,
  todayInParis,
} from '../../../shared/time/calendar';
import { ApplicationStatus } from '../../applications/entities/application.enums';
import { RentalApplication } from '../../applications/entities/rental-application.entity';
import { Incident } from '../../incidents/entities/incident.entity';
import { IncidentStatus } from '../../incidents/entities/incident.enums';
import { Lease } from '../../leases/entities/lease.entity';
import {
  Property,
  PropertyStatus,
} from '../../properties/entities/property.entity';
import {
  RentPayment,
  RentStatus,
} from '../../rents/entities/rent-payment.entity';
import { User } from '../../users/entities/user.entity';
import type {
  AdminActivityStatsDto,
  AdminOverviewDto,
  AdminSignupMonthDto,
  AdminSystemDto,
  AdminUsersStatsDto,
} from '../dto/admin.dto';

const SIGNUP_MONTHS = 6;
const DAY_MS = 24 * 60 * 60 * 1000;

const round2 = (value: number) => Math.round(value * 100) / 100;
const percent = (part: number, total: number) =>
  total === 0 ? 0 : Math.round((part / total) * 100);

type UserCounts = Record<
  | 'total'
  | 'owners'
  | 'tenants'
  | 'admins'
  | 'newLast30Days'
  | 'activeLast30Days'
  | 'verified'
  | 'twoFactor'
  | 'suspended'
  | 'locked',
  string
>;

/** Indicateurs de toute la plateforme, pour la console d'administration. */
@Injectable()
export class GetAdminOverviewUseCase {
  constructor(
    private readonly dataSource: DataSource,
    private readonly config: ConfigService,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(Property)
    private readonly properties: Repository<Property>,
    @InjectRepository(Lease) private readonly leases: Repository<Lease>,
    @InjectRepository(RentPayment)
    private readonly rents: Repository<RentPayment>,
    @InjectRepository(Incident)
    private readonly incidents: Repository<Incident>,
    @InjectRepository(RentalApplication)
    private readonly applications: Repository<RentalApplication>,
  ) {}

  async execute(now = new Date()): Promise<AdminOverviewDto> {
    const today = todayInParis(now);
    const [users, signups, activity, system] = await Promise.all([
      this.userStats(now),
      this.signupsByMonth(today),
      this.activityStats(today),
      this.systemStatus(now),
    ]);
    return { users, signups, activity, system };
  }

  private async userStats(now: Date): Promise<AdminUsersStatsDto> {
    const since = new Date(now.getTime() - 30 * DAY_MS);
    const row = await this.users
      .createQueryBuilder('u')
      .select('COUNT(*)', 'total')
      .addSelect(`COUNT(*) FILTER (WHERE u.role = 'owner')`, 'owners')
      .addSelect(`COUNT(*) FILTER (WHERE u.role = 'tenant')`, 'tenants')
      .addSelect(`COUNT(*) FILTER (WHERE u.role = 'admin')`, 'admins')
      .addSelect(
        'COUNT(*) FILTER (WHERE u.created_at >= :since)',
        'newLast30Days',
      )
      .addSelect(
        'COUNT(*) FILTER (WHERE u.last_login_at >= :since)',
        'activeLast30Days',
      )
      .addSelect(
        'COUNT(*) FILTER (WHERE u.email_verified_at IS NOT NULL)',
        'verified',
      )
      .addSelect('COUNT(*) FILTER (WHERE u.two_factor_enabled)', 'twoFactor')
      .addSelect(`COUNT(*) FILTER (WHERE u.status <> 'active')`, 'suspended')
      .addSelect('COUNT(*) FILTER (WHERE u.locked_until > :now)', 'locked')
      .setParameters({ since, now })
      .getRawOne<UserCounts>();

    const n = (key: keyof UserCounts) => Number(row?.[key] ?? 0);
    const total = n('total');
    return {
      total,
      owners: n('owners'),
      tenants: n('tenants'),
      admins: n('admins'),
      newLast30Days: n('newLast30Days'),
      activeLast30Days: n('activeLast30Days'),
      verifiedRate: percent(n('verified'), total),
      twoFactorRate: percent(n('twoFactor'), total),
      suspended: n('suspended'),
      locked: n('locked'),
    };
  }

  private async signupsByMonth(today: string): Promise<AdminSignupMonthDto[]> {
    const [year, month] = today.split('-').map(Number);
    const first = new Date(Date.UTC(year, month - SIGNUP_MONTHS, 1))
      .toISOString()
      .slice(0, 10);
    const months = monthStartsBetween(first, today);

    const rows = await this.users
      .createQueryBuilder('u')
      .select(
        `to_char(u.created_at AT TIME ZONE 'Europe/Paris', 'YYYY-MM')`,
        'month',
      )
      .addSelect(`COUNT(*) FILTER (WHERE u.role = 'owner')`, 'owners')
      .addSelect(`COUNT(*) FILTER (WHERE u.role = 'tenant')`, 'tenants')
      .where(
        `u.created_at >= (CAST(:first AS date) AT TIME ZONE 'Europe/Paris')`,
        {
          first,
        },
      )
      .groupBy('month')
      .getRawMany<{ month: string; owners: string; tenants: string }>();

    const byMonth = new Map(rows.map((r) => [r.month, r]));
    return months.map((start) => {
      const key = start.slice(0, 7);
      const row = byMonth.get(key);
      return {
        month: key,
        label: monthLabel(start),
        owners: Number(row?.owners ?? 0),
        tenants: Number(row?.tenants ?? 0),
      };
    });
  }

  private async activityStats(today: string): Promise<AdminActivityStatsDto> {
    const [
      properties,
      activeLeases,
      rents,
      openIncidents,
      pendingApplications,
    ] = await Promise.all([
      this.properties.find({
        select: { id: true, status: true, listed: true },
      }),
      this.leases.count({ where: { terminatedAt: IsNull() } }),
      this.rents.find(),
      this.incidents.count({
        where: { status: In([IncidentStatus.New, IncidentStatus.InProgress]) },
      }),
      this.applications.count({
        where: { status: ApplicationStatus.Pending },
      }),
    ]);

    const byStatus = (status: PropertyStatus) =>
      properties.filter((p) => p.status === status).length;
    const thisMonth = today.slice(0, 7);
    const overdue = rents.filter((rent) => {
      const status = rent.statusOn(today);
      return status === RentStatus.Late || status === RentStatus.Unpaid;
    });

    return {
      properties: properties.length,
      vacantProperties: byStatus(PropertyStatus.Vacant),
      occupiedProperties: byStatus(PropertyStatus.Occupied),
      propertiesUnderWorks: byStatus(PropertyStatus.UnderWorks),
      listedProperties: properties.filter((p) => p.listed).length,
      activeLeases,
      rentsCollectedThisMonth: round2(
        rents
          .filter((rent) => rent.paymentDate?.startsWith(thisMonth))
          .reduce((sum, rent) => sum + (rent.amountPaid ?? 0), 0),
      ),
      overdueRents: overdue.length,
      overdueAmount: round2(
        overdue.reduce(
          (sum, rent) => sum + rent.amount - (rent.amountPaid ?? 0),
          0,
        ),
      ),
      openIncidents,
      pendingApplications,
    };
  }

  private async systemStatus(now: Date): Promise<AdminSystemDto> {
    let database: AdminSystemDto['database'] = 'up';
    let databaseLatencyMs: number | null = null;
    const started = performance.now();
    try {
      await this.dataSource.query('SELECT 1');
      databaseLatencyMs = Math.round(performance.now() - started);
    } catch {
      database = 'down';
    }

    return {
      database,
      databaseLatencyMs,
      uptimeSeconds: Math.floor(process.uptime()),
      nodeVersion: process.version,
      memoryRssMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
      environment: this.config.get<string>('NODE_ENV') ?? 'development',
      checkedAt: now.toISOString(),
    };
  }
}
