import type { Repository } from 'typeorm';
import {
  Incident,
  IncidentStatus,
} from '../../incidents/entities/incident.entity';
import { Lease } from '../../leases/entities/lease.entity';
import {
  Property,
  PropertyStatus,
} from '../../properties/entities/property.entity';
import { RentPayment } from '../../rents/entities/rent-payment.entity';
import type { RentScheduleService } from '../../rents/services/rent-schedule.service';
import { GetOwnerSummaryUseCase } from './get-owner-summary.use-case';

const TODAY = '2026-06-20';

const property = (id: string, fields: Partial<Property> = {}): Property =>
  Object.assign(new Property(), {
    id,
    address: `${id} rue des Lilas`,
    status: PropertyStatus.Vacant,
    monthlyRent: 500,
    ...fields,
  });

const lease = (fields: Partial<Lease> = {}): Lease =>
  Object.assign(new Lease(), {
    id: 'lease-1',
    propertyId: 'p1',
    tenantId: 'ten-1',
    startDate: '2025-01-01',
    endDate: null,
    terminatedAt: null,
    createdAt: new Date('2025-01-01T10:00:00Z'),
    tenant: { firstName: 'Alice', lastName: 'Martin' },
    property: { name: 'T2 Lyon', address: '1 rue des Lilas' },
    ...fields,
  });

const rent = (id: string, fields: Partial<RentPayment> = {}): RentPayment =>
  Object.assign(new RentPayment(), {
    id,
    periodStart: '2026-06-01',
    dueDate: '2026-06-05',
    amount: 800,
    amountPaid: null,
    paymentDate: null,
    lease: lease(),
    ...fields,
  });

const incident = (id: string, status: IncidentStatus): Incident =>
  Object.assign(new Incident(), {
    id,
    title: 'Fuite',
    status,
    createdAt: new Date('2026-06-10T08:00:00Z'),
  });

function summaryOf({
  properties = [] as Property[],
  leases = [] as Lease[],
  rents = [] as RentPayment[],
  incidents = [] as Incident[],
}) {
  const repository = <T extends object>(rows: T[]) =>
    ({ find: () => Promise.resolve(rows) }) as unknown as Repository<T>;
  return new GetOwnerSummaryUseCase(
    repository(properties),
    repository(leases),
    repository(rents),
    repository(incidents),
    {
      syncForOwner: () => Promise.resolve(),
    } as unknown as RentScheduleService,
  ).execute('owner-1', TODAY);
}

describe('GetOwnerSummaryUseCase', () => {
  it('reste cohérent pour un propriétaire sans aucun bien', async () => {
    const summary = await summaryOf({});
    expect(summary.kpis).toEqual({
      occupancyRate: 0,
      totalMonthlyRent: 0,
      overdueAmount: 0,
      overdueCount: 0,
      openIncidents: 0,
      totalProperties: 0,
      rentedProperties: 0,
    });
    expect(summary.alerts).toEqual([]);
    expect(summary.topProperties).toEqual([]);
  });

  it('calcule l’occupation et la répartition des biens', async () => {
    const { kpis, propertySummary } = await summaryOf({
      properties: [
        property('p1', { status: PropertyStatus.Occupied }),
        property('p2'),
        property('p3', { status: PropertyStatus.UnderWorks }),
      ],
    });
    expect(kpis.occupancyRate).toBe(33.33);
    expect(propertySummary).toEqual({
      total: 3,
      rented: 1,
      vacant: 1,
      underWorks: 1,
    });
  });

  it('n’additionne que les loyers encaissés ce mois-ci', async () => {
    const { kpis } = await summaryOf({
      rents: [
        rent('a', { paymentDate: '2026-06-04', amountPaid: 800 }),
        rent('b', { paymentDate: '2026-06-15', amountPaid: 450.5 }),
        rent('c', { paymentDate: '2026-05-30', amountPaid: 900 }),
      ],
    });
    expect(kpis.totalMonthlyRent).toBe(1250.5);
  });

  it('classe les retards du plus ancien au plus récent et compte chaque locataire une fois', async () => {
    const { kpis, alerts } = await summaryOf({
      rents: [
        rent('retard'),
        rent('impaye', { dueDate: '2026-04-05' }),
        rent('a-venir', { dueDate: '2026-07-05' }),
        rent('autre', { lease: lease({ tenantId: 'ten-2' }), amount: 600 }),
      ],
    });

    expect(alerts.map((a) => [a.id, a.severity])).toEqual([
      ['impaye', 'high'],
      ['retard', 'medium'],
      ['autre', 'medium'],
    ]);
    expect(alerts[0]).toMatchObject({
      tenantName: 'Alice Martin',
      daysOverdue: 76,
    });
    expect(kpis.overdueAmount).toBe(2200);
    expect(kpis.overdueCount).toBe(2);
  });

  it('ne compte que les incidents encore ouverts', async () => {
    const { kpis } = await summaryOf({
      incidents: [
        incident('i1', IncidentStatus.New),
        incident('i2', IncidentStatus.InProgress),
        incident('i3', IncidentStatus.Resolved),
        incident('i4', IncidentStatus.Cancelled),
      ],
    });
    expect(kpis.openIncidents).toBe(2);
  });

  it('mélange paiements, baux et incidents du plus récent au plus ancien', async () => {
    const { recentActivity } = await summaryOf({
      leases: [lease({ terminatedAt: '2026-06-12' })],
      rents: [rent('r1', { paymentDate: '2026-06-15', amountPaid: 800 })],
      incidents: [incident('i1', IncidentStatus.New)],
    });
    expect(recentActivity.map((item) => item.id)).toEqual([
      'payment-r1',
      'lease-end-lease-1',
      'incident-i1',
      'lease-lease-1',
    ]);
  });

  it('mesure l’occupation des biens sur les 12 derniers mois', async () => {
    const { topProperties } = await summaryOf({
      properties: [
        property('p1', { monthlyRent: 600 }),
        property('p2', { monthlyRent: 900 }),
        property('p3', { monthlyRent: 300 }),
      ],
      leases: [
        lease({ propertyId: 'p1' }),
        // Loué de janvier à juin 2026 : 6 mois sur les 12 de la fenêtre.
        lease({ id: 'l2', propertyId: 'p2', startDate: '2026-01-01' }),
      ],
    });
    expect(topProperties.map((p) => [p.id, p.occupancyRate])).toEqual([
      ['p2', 50],
      ['p1', 100],
      ['p3', 0],
    ]);
  });
});
