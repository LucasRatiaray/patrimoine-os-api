import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { todayInParis } from '../../../shared/time/calendar';
import { Lease } from '../../leases/entities/lease.entity';
import { RentPayment } from '../../rents/entities/rent-payment.entity';
import { RentReminder } from '../../rents/entities/rent-reminder.entity';
import { RentScheduleService } from '../../rents/services/rent-schedule.service';
import type { PortalOverviewDto } from '../dto/tenant-portal.dto';
import { PortalLeaseDto } from '../dto/tenant-portal.dto';
import { TenantAccountResolver } from '../services/tenant-account.resolver';

/** Baux des fiches liées au compte, avec bien et bailleur. */
@Injectable()
export class PortalLeasesReader {
  constructor(
    @InjectRepository(Lease)
    private readonly leases: Repository<Lease>,
  ) {}

  async forTenants(tenantIds: string[]): Promise<Lease[]> {
    if (tenantIds.length === 0) {
      return [];
    }
    return this.leases.find({
      where: { tenantId: In(tenantIds) },
      relations: { property: true, owner: true },
      // Un bien supprimé reste visible dans l'historique du locataire.
      withDeleted: true,
      order: { startDate: 'DESC' },
    });
  }
}

@Injectable()
export class GetPortalOverviewUseCase {
  constructor(
    private readonly accounts: TenantAccountResolver,
    private readonly leasesReader: PortalLeasesReader,
  ) {}

  async execute(userId: string): Promise<PortalOverviewDto | null> {
    const account = await this.accounts.resolve(userId);
    if (account === null) {
      return null;
    }

    const { user, tenants } = account;
    // Les coordonnées saisies par le bailleur priment (téléphone notamment).
    const record = tenants[0];
    const leases = await this.leasesReader.forTenants(tenants.map((t) => t.id));
    const sorted = [...leases].sort(
      (a, b) => Number(b.isActive()) - Number(a.isActive()),
    );

    return {
      linked: tenants.length > 0,
      profile: {
        firstName: record?.firstName ?? user.firstName,
        lastName: record?.lastName ?? user.lastName,
        email: user.email,
        phone: record?.phone ?? user.phoneNumber ?? '',
      },
      leases: sorted.map((lease) => PortalLeaseDto.fromEntity(lease)),
    };
  }
}

@Injectable()
export class ListPortalRentsUseCase {
  constructor(
    private readonly accounts: TenantAccountResolver,
    private readonly leasesReader: PortalLeasesReader,
    private readonly schedule: RentScheduleService,
    @InjectRepository(RentPayment)
    private readonly rents: Repository<RentPayment>,
  ) {}

  async execute(
    userId: string,
    today = todayInParis(),
  ): Promise<RentPayment[]> {
    const account = await this.accounts.resolve(userId);
    if (account === null || account.tenants.length === 0) {
      return [];
    }

    const leases = await this.leasesReader.forTenants(
      account.tenants.map((t) => t.id),
    );
    if (leases.length === 0) {
      return [];
    }

    // Les échéances sont générées à la lecture, propriétaire par propriétaire.
    for (const ownerId of new Set(leases.map((lease) => lease.ownerId))) {
      await this.schedule.syncForOwner(ownerId, today);
    }

    return this.rents.find({
      where: { leaseId: In(leases.map((lease) => lease.id)) },
      relations: { lease: { property: true, tenant: true } },
      withDeleted: true,
      order: { dueDate: 'DESC', id: 'ASC' },
    });
  }
}

@Injectable()
export class ListPortalRemindersUseCase {
  constructor(
    private readonly rentsUseCase: ListPortalRentsUseCase,
    @InjectRepository(RentReminder)
    private readonly reminders: Repository<RentReminder>,
  ) {}

  async execute(userId: string): Promise<RentReminder[]> {
    const rents = await this.rentsUseCase.execute(userId);
    if (rents.length === 0) {
      return [];
    }

    return this.reminders.find({
      where: { rentId: In(rents.map((rent) => rent.id)) },
      order: { sentOn: 'DESC', createdAt: 'DESC' },
    });
  }
}
