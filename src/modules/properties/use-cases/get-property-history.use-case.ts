import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ok, type Result } from '../../../shared/result';
import { Incident } from '../../incidents/entities/incident.entity';
import { IncidentStatus } from '../../incidents/entities/incident.enums';
import { Lease } from '../../leases/entities/lease.entity';
import {
  type PropertyHistoryEventDto,
  PropertyHistoryType,
} from '../dto/property-history-response.dto';
import { PropertyComparison } from '../entities/property-comparison.entity';
import {
  GetPropertyUseCase,
  type PropertyNotFound,
} from './get-property.use-case';

const CLOSED_LABEL: Partial<Record<IncidentStatus, string>> = {
  [IncidentStatus.Resolved]: 'Incident résolu',
  [IncidentStatus.Cancelled]: 'Incident annulé',
};

/**
 * Historique d'un bien, du plus récent au plus ancien. Rien n'est stocké en
 * plus : les événements sont déduits des baux, des comparatifs de travaux et
 * des incidents, ce qui les garde toujours à jour.
 */
@Injectable()
export class GetPropertyHistoryUseCase {
  constructor(
    private readonly getProperty: GetPropertyUseCase,
    @InjectRepository(Lease)
    private readonly leases: Repository<Lease>,
    @InjectRepository(PropertyComparison)
    private readonly comparisons: Repository<PropertyComparison>,
    @InjectRepository(Incident)
    private readonly incidents: Repository<Incident>,
  ) {}

  async execute(
    ownerId: string,
    propertyId: string,
  ): Promise<Result<PropertyHistoryEventDto[], PropertyNotFound>> {
    const property = await this.getProperty.execute(ownerId, propertyId);
    if (!property.ok) {
      return property;
    }

    const [leases, comparisons, incidents] = await Promise.all([
      this.leases.find({
        where: { propertyId, ownerId },
        relations: { tenant: true },
        // Un locataire supprimé reste dans l'historique du bien.
        withDeleted: true,
      }),
      this.comparisons.find({ where: { propertyId } }),
      this.incidents.find({
        where: { propertyId, ownerId },
        relations: { events: true },
      }),
    ]);

    return ok(
      [
        ...leases.flatMap(leaseEvents),
        ...comparisons.map(repairEvent),
        ...incidents.flatMap(incidentEvents),
      ].sort((a, b) => b.date.localeCompare(a.date)),
    );
  }
}

function leaseEvents(lease: Lease): PropertyHistoryEventDto[] {
  const { tenant } = lease;
  const name = tenant ? `${tenant.firstName} ${tenant.lastName}` : 'Locataire';

  const events: PropertyHistoryEventDto[] = [
    {
      id: `lease-start-${lease.id}`,
      date: lease.startDate,
      type: PropertyHistoryType.Tenant,
      title: `Début du bail : ${name}`,
      description: `Durée : ${lease.durationLabel}.`,
    },
  ];
  if (lease.terminatedAt !== null) {
    events.push({
      id: `lease-end-${lease.id}`,
      date: lease.terminatedAt,
      type: PropertyHistoryType.Tenant,
      title: `Fin du bail : ${name}`,
      description: 'Bail résilié.',
    });
  }
  return events;
}

function repairEvent(comparison: PropertyComparison): PropertyHistoryEventDto {
  return {
    id: `repair-${comparison.id}`,
    date: comparison.doneOn ?? comparison.createdAt.toISOString().slice(0, 10),
    type: PropertyHistoryType.Repair,
    title: `Travaux : ${comparison.title}`,
    description: comparison.category,
  };
}

function incidentEvents(incident: Incident): PropertyHistoryEventDto[] {
  const events: PropertyHistoryEventDto[] = [
    {
      id: `incident-${incident.id}`,
      date: incident.createdAt.toISOString(),
      type: PropertyHistoryType.Incident,
      title: `Incident signalé : ${incident.title}`,
      description: incident.description,
    },
  ];

  const closedLabel = CLOSED_LABEL[incident.status];
  const closing = (incident.events ?? [])
    .filter((event) => event.status === incident.status)
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
  if (closedLabel !== undefined && closing !== undefined) {
    events.push({
      id: `incident-closed-${incident.id}`,
      date: closing.createdAt.toISOString(),
      type: PropertyHistoryType.Incident,
      title: `${closedLabel} : ${incident.title}`,
      description: closing.comment,
    });
  }
  return events;
}
