import { err, ok } from '../../../shared/result';
import { IncidentStatus } from '../../incidents/entities/incident.enums';
import { GetPropertyHistoryUseCase } from './get-property-history.use-case';

const at = (iso: string) => new Date(iso);

function setup() {
  const mocks = {
    getProperty: jest.fn().mockResolvedValue(ok({ id: 'prop-1' })),
    leases: jest.fn().mockResolvedValue([]),
    comparisons: jest.fn().mockResolvedValue([]),
    incidents: jest.fn().mockResolvedValue([]),
  };
  const useCase = new GetPropertyHistoryUseCase(
    { execute: mocks.getProperty } as never,
    { find: mocks.leases } as never,
    { find: mocks.comparisons } as never,
    { find: mocks.incidents } as never,
  );
  const history = async () => {
    const result = await useCase.execute('owner-1', 'prop-1');
    if (!result.ok) throw new Error('historique attendu');
    return result.value;
  };
  return { useCase, history, ...mocks };
}

const lease = (fields: object) => ({
  id: 'lease-1',
  tenant: { firstName: 'Alice', lastName: 'Martin' },
  startDate: '2025-01-01',
  durationLabel: '3 ans (vide)',
  terminatedAt: null,
  ...fields,
});

const incident = (fields: object) => ({
  id: 'inc-1',
  title: 'Fuite',
  description: 'Sous l’évier',
  status: IncidentStatus.New,
  createdAt: at('2025-03-10T08:00:00Z'),
  events: [],
  ...fields,
});

describe('GetPropertyHistoryUseCase', () => {
  it('ne lit rien si le bien n’appartient pas au propriétaire', async () => {
    const { useCase, getProperty, leases, comparisons, incidents } = setup();
    getProperty.mockResolvedValue(err({ code: 'PROPERTY_NOT_FOUND' }));

    expect(await useCase.execute('owner-2', 'prop-1')).toEqual(
      err({ code: 'PROPERTY_NOT_FOUND' }),
    );
    expect(getProperty).toHaveBeenCalledWith('owner-2', 'prop-1');
    for (const find of [leases, comparisons, incidents]) {
      expect(find).not.toHaveBeenCalled();
    }
  });

  it('mélange baux, travaux et incidents, du plus récent au plus ancien', async () => {
    const { history, leases, comparisons, incidents } = setup();
    leases.mockResolvedValue([lease({ terminatedAt: '2025-12-31' })]);
    comparisons.mockResolvedValue([
      {
        id: 'cmp-1',
        title: 'Cuisine',
        category: 'Peinture',
        doneOn: '2025-06-01',
      },
    ]);
    incidents.mockResolvedValue([incident({})]);

    expect((await history()).map((e) => [e.date, e.type, e.title])).toEqual([
      ['2025-12-31', 'tenant', 'Fin du bail : Alice Martin'],
      ['2025-06-01', 'repair', 'Travaux : Cuisine'],
      ['2025-03-10T08:00:00.000Z', 'incident', 'Incident signalé : Fuite'],
      ['2025-01-01', 'tenant', 'Début du bail : Alice Martin'],
    ]);
  });

  it('n’annonce pas de fin pour un bail en cours', async () => {
    const { history, leases } = setup();
    leases.mockResolvedValue([lease({})]);

    expect((await history()).map((e) => e.id)).toEqual(['lease-start-lease-1']);
  });

  it('garde les baux des locataires supprimés', async () => {
    const { history, leases } = setup();
    await history();

    expect(leases).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { propertyId: 'prop-1', ownerId: 'owner-1' },
        withDeleted: true,
      }),
    );
  });

  it('date les travaux sans date de fin du jour de leur ajout', async () => {
    const { history, comparisons } = setup();
    comparisons.mockResolvedValue([
      {
        id: 'cmp-1',
        title: 'Salon',
        category: 'Sol',
        doneOn: null,
        createdAt: at('2025-07-02T15:00:00Z'),
      },
    ]);

    expect((await history())[0].date).toBe('2025-07-02');
  });

  it.each([
    [IncidentStatus.Resolved, 'Incident résolu : Fuite'],
    [IncidentStatus.Cancelled, 'Incident annulé : Fuite'],
  ])('ajoute la clôture d’un incident %s', async (status, title) => {
    const { history, incidents } = setup();
    incidents.mockResolvedValue([
      incident({
        status,
        events: [
          {
            status,
            comment: 'Joint changé',
            createdAt: at('2025-03-12T09:00:00Z'),
          },
          {
            status: IncidentStatus.InProgress,
            comment: 'Plombier prévu',
            createdAt: at('2025-03-11T09:00:00Z'),
          },
        ],
      }),
    ]);

    const [closing, reported] = await history();
    expect(closing).toMatchObject({
      title,
      description: 'Joint changé',
      date: '2025-03-12T09:00:00.000Z',
    });
    expect(reported.title).toBe('Incident signalé : Fuite');
  });

  it('n’ajoute pas de clôture pour un incident en cours', async () => {
    const { history, incidents } = setup();
    const status = IncidentStatus.InProgress;
    incidents.mockResolvedValue([
      incident({
        status,
        events: [
          { status, comment: 'Vu', createdAt: at('2025-03-11T09:00:00Z') },
        ],
      }),
    ]);

    expect(await history()).toHaveLength(1);
  });
});
