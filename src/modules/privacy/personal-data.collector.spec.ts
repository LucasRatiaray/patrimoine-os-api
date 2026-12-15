import { In } from 'typeorm';
import { ChatMessage } from '../chat/entities/chat-message.entity';
import { Incident } from '../incidents/entities/incident.entity';
import { Lease } from '../leases/entities/lease.entity';
import { PropertyComparison } from '../properties/entities/property-comparison.entity';
import { Property } from '../properties/entities/property.entity';
import { RentPayment } from '../rents/entities/rent-payment.entity';
import { Tenant } from '../tenants/entities/tenant.entity';
import { type User, UserRole } from '../users/entities/user.entity';
import { PersonalDataCollector } from './personal-data.collector';

const createdAt = new Date('2026-01-01T10:00:00Z');
const account = (role: UserRole) => ({ id: 'user-1', role }) as User;

const property = Object.assign(new Property(), {
  id: 'prop-1',
  name: 'T2 Lyon',
  photos: [],
  latitude: null,
  longitude: null,
  createdAt,
  deletedAt: new Date('2026-06-01T00:00:00Z'),
});
const tenant = Object.assign(new Tenant(), {
  id: 'ten-1',
  firstName: 'Alice',
  lastName: 'Martin',
  email: 'alice@example.com',
  phone: '',
});
const lease = Object.assign(new Lease(), {
  id: 'lease-1',
  tenantId: 'ten-1',
  startDate: '2026-01-01',
  endDate: null,
  terminatedAt: null,
  property,
  tenant,
});
const rent = Object.assign(new RentPayment(), {
  id: 'rent-1',
  leaseId: 'lease-1',
  periodStart: '2026-01-01',
  dueDate: '2026-01-05',
  amount: 630,
  paymentDate: '2026-01-04',
  lease,
});
const incident = Object.assign(new Incident(), {
  id: 'inc-1',
  title: 'Fuite',
  createdAt,
});
const message = (id: string, conversationId: string) =>
  Object.assign(new ChatMessage(), { id, conversationId, createdAt });

/** Dépôt simulé : `find` et, pour l'effacement, une requête construite. */
function repository(rows: object[] = [], joined: object[] = []) {
  const query = {
    innerJoin: jest.fn().mockReturnThis(),
    withDeleted: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    getMany: jest.fn().mockResolvedValue(joined),
  };
  return {
    find: jest.fn().mockResolvedValue(rows),
    createQueryBuilder: jest.fn(() => query),
    query,
  };
}

function setup(tenants: Tenant[] = [tenant]) {
  const comparison = Object.assign(new PropertyComparison(), {
    beforeStorageKey: 'comparisons/1.jpg',
    afterStorageKey: 'comparisons/2.jpg',
  });
  const repositories = {
    properties: repository([property]),
    tenants: repository([tenant]),
    leases: repository([lease]),
    rents: repository([rent]),
    reminders: repository([{ id: 'rem-1', rentId: 'rent-1' }]),
    incidents: repository([incident]),
    attachments: repository([], [{ storageKey: 'incidents/1.jpg' }]),
    applications: repository([]),
    documents: repository([], [{ storageKey: 'applications/1.pdf' }]),
    conversations: repository([
      { id: 'c1', property, tenant },
      { id: 'c2', property, tenant },
    ]),
    messages: repository([message('m1', 'c1'), message('m2', 'c2')]),
    devices: repository([
      {
        token: 'ExponentPushToken[secret]',
        platform: 'ios',
        createdAt,
        updatedAt: createdAt,
      },
    ]),
    propertyFiles: repository([], [{ storageKey: 'properties/1.jpg' }]),
    comparisons: repository([], [comparison]),
  };
  const r = repositories as unknown as Record<string, never>;
  const collector = new PersonalDataCollector(
    r.properties,
    r.tenants,
    r.leases,
    r.rents,
    r.reminders,
    r.incidents,
    r.attachments,
    r.applications,
    r.documents,
    r.conversations,
    r.messages,
    r.devices,
    r.propertyFiles,
    r.comparisons,
    { resolve: jest.fn().mockResolvedValue({ tenants }) } as never,
  );
  return { collector, ...repositories };
}

describe('PersonalDataCollector.collect', () => {
  it('exporte les données du propriétaire, biens supprimés compris', async () => {
    const { collector, properties, leases, rents, incidents } = setup();
    const data = await collector.collect(account(UserRole.Owner));

    expect(data.properties[0]).toMatchObject({
      id: 'prop-1',
      deletedAt: '2026-06-01T00:00:00.000Z',
    });
    expect(data.tenantRecords[0].activeLease?.leaseId).toBe('lease-1');
    expect(data.rents[0].period).toBe('Janvier 2026');
    expect(data).toMatchObject({
      leases: [{ id: 'lease-1' }],
      reminders: [{ id: 'rem-1' }],
      incidents: [{ id: 'inc-1' }],
    });
    for (const source of [properties, leases, rents, incidents]) {
      expect(source.find).toHaveBeenCalledWith(
        expect.objectContaining({ where: { ownerId: 'user-1' } }),
      );
    }
  });

  it('range chaque message dans sa conversation', async () => {
    const { conversations } = await setup().collector.collect(
      account(UserRole.Owner),
    );
    expect(
      conversations.map((c) => [c.id, c.messages.map((m) => m.id)]),
    ).toEqual([
      ['c1', ['m1']],
      ['c2', ['m2']],
    ]);
  });

  it('n’exporte pas le jeton de notification des téléphones', async () => {
    const data = await setup().collector.collect(account(UserRole.Owner));
    expect(data.pushDevices).toEqual([
      {
        platform: 'ios',
        registeredAt: createdAt.toISOString(),
        updatedAt: createdAt.toISOString(),
      },
    ]);
    expect(JSON.stringify(data)).not.toContain('ExponentPushToken');
  });

  it('limite le locataire à ce qui le concerne, sans les biens du bailleur', async () => {
    const { collector, properties, leases, incidents, rents, applications } =
      setup();
    const data = await collector.collect(account(UserRole.Tenant));

    expect(data.properties).toEqual([]);
    expect(properties.find).not.toHaveBeenCalled();
    expect(data.tenantRecords.map((t) => t.id)).toEqual(['ten-1']);
    expect(data.reminders.map((r) => r.id)).toEqual(['rem-1']);
    for (const source of [leases, incidents]) {
      expect(source.find).toHaveBeenCalledWith(
        expect.objectContaining({ where: { tenantId: In(['ten-1']) } }),
      );
    }
    expect(rents.find).toHaveBeenCalledWith(
      expect.objectContaining({ where: { leaseId: In(['lease-1']) } }),
    );
    expect(applications.find).toHaveBeenCalledWith(
      expect.objectContaining({ where: { applicantId: 'user-1' } }),
    );
  });

  it('n’exporte que les candidatures d’un compte sans fiche locataire', async () => {
    const { collector, leases, applications } = setup([]);
    const data = await collector.collect(account(UserRole.Tenant));
    expect(applications.find).toHaveBeenCalled();
    expect(leases.find).not.toHaveBeenCalled();
    expect(data).toMatchObject({ tenantRecords: [], conversations: [] });
  });

  it('n’a pas de données métier à exporter pour un administrateur', async () => {
    const { collector, properties, applications } = setup();
    const data = await collector.collect(account(UserRole.Admin));
    expect(data).toMatchObject({ properties: [], applications: [] });
    expect(properties.find).not.toHaveBeenCalled();
    expect(applications.find).not.toHaveBeenCalled();
  });
});

describe('PersonalDataCollector.storageKeysToErase', () => {
  it('liste tous les fichiers à effacer avec le compte', async () => {
    const { collector, documents, propertyFiles, comparisons } = setup();
    expect(await collector.storageKeysToErase('user-1')).toEqual([
      'properties/1.jpg',
      'incidents/1.jpg',
      'applications/1.pdf',
      'comparisons/1.jpg',
      'comparisons/2.jpg',
    ]);
    // Les fichiers des biens déjà supprimés doivent partir aussi.
    expect(propertyFiles.query.withDeleted).toHaveBeenCalled();
    expect(comparisons.query.withDeleted).toHaveBeenCalled();
    // Dossiers reçus comme bailleur ou déposés comme candidat.
    expect(documents.query.where).toHaveBeenCalledWith(
      'app.owner_id = :userId OR app.applicant_id = :userId',
      { userId: 'user-1' },
    );
  });
});
