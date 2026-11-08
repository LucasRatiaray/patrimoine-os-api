import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository, type FindOptionsWhere } from 'typeorm';
import { MailService } from '../../../core/mail/mail.service';
import { err, ok, type Result } from '../../../shared/result';
import type { AuthenticatedUser } from '../../auth/types/authenticated-user';
import { Lease } from '../../leases/entities/lease.entity';
import { PushNotificationService } from '../../notifications/services/push-notification.service';
import { Property } from '../../properties/entities/property.entity';
import { TenantAccountResolver } from '../../tenant-portal/services/tenant-account.resolver';
import { User, UserRole } from '../../users/entities/user.entity';
import type {
  CreateIncidentDto,
  UpdateIncidentStatusDto,
} from '../dto/incident.dto';
import { IncidentEvent } from '../entities/incident-event.entity';
import { Incident, IncidentStatus } from '../entities/incident.entity';

export type IncidentNotFound = { code: 'INCIDENT_NOT_FOUND' };
export type CreateIncidentError = { code: 'LEASE_NOT_FOUND' };
export type UpdateIncidentError =
  | IncidentNotFound
  | { code: 'INCIDENT_CLOSED' }
  | { code: 'TRANSITION_NOT_ALLOWED' };

const WITH_DETAILS = {
  property: true,
  tenant: true,
  events: true,
  attachments: true,
} as const;

const STATUS_LABELS: Record<IncidentStatus, string> = {
  [IncidentStatus.New]: 'nouveau',
  [IncidentStatus.InProgress]: 'en cours',
  [IncidentStatus.Resolved]: 'résolu',
  [IncidentStatus.Cancelled]: 'annulé',
};

/**
 * Périmètre visible : un propriétaire voit les incidents de ses biens, un
 * locataire ceux de ses fiches. `null` = rien de visible.
 */
@Injectable()
export class IncidentScope {
  constructor(private readonly accounts: TenantAccountResolver) {}

  async whereFor(
    user: AuthenticatedUser,
  ): Promise<FindOptionsWhere<Incident> | null> {
    if (user.role === UserRole.Owner) {
      return { ownerId: user.id };
    }
    if (user.role === UserRole.Tenant) {
      const account = await this.accounts.resolve(user.id);
      const tenantIds = account?.tenants.map((t) => t.id) ?? [];
      return tenantIds.length > 0 ? { tenantId: In(tenantIds) } : null;
    }
    return null;
  }
}

@Injectable()
export class ListIncidentsUseCase {
  constructor(
    @InjectRepository(Incident)
    private readonly incidents: Repository<Incident>,
    private readonly scope: IncidentScope,
  ) {}

  async execute(user: AuthenticatedUser): Promise<Incident[]> {
    const where = await this.scope.whereFor(user);
    if (where === null) {
      return [];
    }
    return this.incidents.find({
      where,
      relations: WITH_DETAILS,
      withDeleted: true,
      order: { createdAt: 'DESC' },
    });
  }
}

@Injectable()
export class GetIncidentUseCase {
  constructor(
    @InjectRepository(Incident)
    private readonly incidents: Repository<Incident>,
    private readonly scope: IncidentScope,
  ) {}

  async execute(
    user: AuthenticatedUser,
    incidentId: string,
  ): Promise<Result<Incident, IncidentNotFound>> {
    const where = await this.scope.whereFor(user);
    const incident =
      where === null
        ? null
        : await this.incidents.findOne({
            where: { ...where, id: incidentId },
            relations: WITH_DETAILS,
            withDeleted: true,
          });

    return incident === null
      ? err({ code: 'INCIDENT_NOT_FOUND' })
      : ok(incident);
  }
}

@Injectable()
export class CreateIncidentUseCase {
  constructor(
    private readonly dataSource: DataSource,
    private readonly accounts: TenantAccountResolver,
    private readonly mail: MailService,
    private readonly push: PushNotificationService,
  ) {}

  /**
   * Le locataire signale un incident sur le logement de l'un de ses baux en
   * cours. Le propriétaire est prévenu par e-mail.
   */
  async execute(
    userId: string,
    dto: CreateIncidentDto,
  ): Promise<Result<string, CreateIncidentError>> {
    const account = await this.accounts.resolve(userId);
    const tenantIds = account?.tenants.map((t) => t.id) ?? [];
    if (account === null || tenantIds.length === 0) {
      return err({ code: 'LEASE_NOT_FOUND' });
    }

    const created = await this.dataSource.transaction(
      async (manager): Promise<Result<Incident, CreateIncidentError>> => {
        const lease = await manager.findOne(Lease, {
          where: { id: dto.leaseId, tenantId: In(tenantIds) },
        });
        if (lease === null || !lease.isActive()) {
          return err({ code: 'LEASE_NOT_FOUND' });
        }

        const incident = await manager.save(
          manager.create(Incident, {
            ownerId: lease.ownerId,
            leaseId: lease.id,
            propertyId: lease.propertyId,
            tenantId: lease.tenantId,
            title: dto.title,
            category: dto.category,
            urgency: dto.urgency,
            description: dto.description,
            status: IncidentStatus.New,
          }),
        );

        await manager.save(
          manager.create(IncidentEvent, {
            incidentId: incident.id,
            status: IncidentStatus.New,
            comment: "Signalement initial de l'incident.",
            authorName: `${account.user.firstName} ${account.user.lastName}`,
            authorRole: UserRole.Tenant,
          }),
        );

        return ok(incident);
      },
    );

    if (!created.ok) {
      return created;
    }
    await this.notifyOwner(
      created.value,
      `${account.user.firstName} ${account.user.lastName}`,
    );
    return ok(created.value.id);
  }

  /** Best-effort : un échec d'envoi n'annule pas le signalement. */
  private async notifyOwner(
    incident: Incident,
    tenantName: string,
  ): Promise<void> {
    const [owner, property] = await Promise.all([
      this.dataSource
        .getRepository(User)
        .findOne({ where: { id: incident.ownerId } }),
      this.dataSource
        .getRepository(Property)
        .findOne({ where: { id: incident.propertyId }, withDeleted: true }),
    ]);
    if (owner === null) {
      return;
    }

    void this.push.notifyUsers([owner.id], {
      title: `Nouvel incident : ${incident.title}`,
      body: `${tenantName} · ${property?.name ?? ''} · urgence ${incident.urgency}`,
      data: { type: 'incident', incidentId: incident.id },
    });

    await this.mail.sendNewIncidentEmail(owner.email, {
      ownerFirstName: owner.firstName,
      tenantName,
      propertyName: property?.name ?? '',
      title: incident.title,
      category: incident.category,
      urgency: incident.urgency,
      description: incident.description,
    });
  }
}

@Injectable()
export class UpdateIncidentStatusUseCase {
  constructor(
    private readonly dataSource: DataSource,
    private readonly getIncident: GetIncidentUseCase,
    @InjectRepository(User)
    private readonly users: Repository<User>,
    private readonly push: PushNotificationService,
  ) {}

  /**
   * Le propriétaire fait avancer l'incident (en cours, résolu, annulé). Le
   * locataire peut seulement annuler un signalement pas encore pris en charge.
   * Un incident résolu ou annulé est clos.
   */
  async execute(
    user: AuthenticatedUser,
    incidentId: string,
    dto: UpdateIncidentStatusDto,
  ): Promise<Result<string, UpdateIncidentError>> {
    const found = await this.getIncident.execute(user, incidentId);
    if (!found.ok) {
      return found;
    }
    const incident = found.value;

    if (incident.isClosed()) {
      return err({ code: 'INCIDENT_CLOSED' });
    }

    const allowed =
      user.role === UserRole.Owner
        ? dto.status !== IncidentStatus.New && dto.status !== incident.status
        : dto.status === IncidentStatus.Cancelled &&
          incident.status === IncidentStatus.New;
    if (!allowed) {
      return err({ code: 'TRANSITION_NOT_ALLOWED' });
    }

    const author = await this.users.findOneOrFail({ where: { id: user.id } });

    await this.dataSource.transaction(async (manager) => {
      await manager.update(
        Incident,
        { id: incident.id },
        { status: dto.status },
      );
      await manager.save(
        manager.create(IncidentEvent, {
          incidentId: incident.id,
          status: dto.status,
          comment:
            dto.comment || `Statut passé à « ${STATUS_LABELS[dto.status]} ».`,
          authorName: `${author.firstName} ${author.lastName}`,
          authorRole: user.role,
        }),
      );
    });

    await this.notifyOtherParty(user, incident, dto);
    return ok(incident.id);
  }

  /** Le propriétaire prévient le locataire, le locataire qui annule prévient le propriétaire. */
  private async notifyOtherParty(
    user: AuthenticatedUser,
    incident: Incident,
    dto: UpdateIncidentStatusDto,
  ): Promise<void> {
    const recipients =
      user.role === UserRole.Owner
        ? await this.push.tenantAccountIds(incident.tenantId).catch(() => [])
        : [incident.ownerId];
    void this.push.notifyUsers(recipients, {
      title: `Incident ${STATUS_LABELS[dto.status]} : ${incident.title}`,
      body: dto.comment || `Statut passé à « ${STATUS_LABELS[dto.status]} ».`,
      data: { type: 'incident', incidentId: incident.id },
    });
  }
}
