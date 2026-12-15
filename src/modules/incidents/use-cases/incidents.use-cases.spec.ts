import { type DataSource, In, type Repository } from 'typeorm';
import type { MailService } from '../../../core/mail/mail.service';
import { err, ok } from '../../../shared/result';
import type { AuthenticatedUser } from '../../auth/types/authenticated-user';
import { Lease } from '../../leases/entities/lease.entity';
import type { PushNotificationService } from '../../notifications/services/push-notification.service';
import type { TenantAccountResolver } from '../../tenant-portal/services/tenant-account.resolver';
import { User, UserRole } from '../../users/entities/user.entity';
import type {
  CreateIncidentDto,
  UpdateIncidentStatusDto,
} from '../dto/incident.dto';
import { IncidentEvent } from '../entities/incident-event.entity';
import {
  Incident,
  IncidentCategory,
  IncidentStatus,
  IncidentUrgency,
} from '../entities/incident.entity';
import {
  CreateIncidentUseCase,
  GetIncidentUseCase,
  IncidentScope,
  ListIncidentsUseCase,
  UpdateIncidentStatusUseCase,
} from './incidents.use-cases';

const owner = { id: 'owner-1', role: UserRole.Owner } as AuthenticatedUser;
const tenant = { id: 'user-1', role: UserRole.Tenant } as AuthenticatedUser;
const admin = { id: 'admin-1', role: UserRole.Admin } as AuthenticatedUser;

const alice = { firstName: 'Alice', lastName: 'Martin' };
const account = { user: alice, tenants: [{ id: 'ten-1' }, { id: 'ten-2' }] };

const accountsWith = (resolved: unknown) =>
  ({
    resolve: jest.fn().mockResolvedValue(resolved),
  }) as unknown as TenantAccountResolver;

const incident = (status = IncidentStatus.New): Incident =>
  Object.assign(new Incident(), {
    id: 'inc-1',
    ownerId: 'owner-1',
    tenantId: 'ten-1',
    propertyId: 'prop-1',
    title: 'Fuite',
    status,
  });

describe('IncidentScope', () => {
  it('limite chacun à ses incidents', async () => {
    const scope = new IncidentScope(accountsWith(account));
    expect(await scope.whereFor(owner)).toEqual({ ownerId: 'owner-1' });
    expect(await scope.whereFor(tenant)).toEqual({
      tenantId: In(['ten-1', 'ten-2']),
    });
  });

  it('ne montre rien à un administrateur ni à un compte sans fiche', async () => {
    expect(
      await new IncidentScope(accountsWith(account)).whereFor(admin),
    ).toBeNull();
    expect(
      await new IncidentScope(accountsWith(null)).whereFor(tenant),
    ).toBeNull();
  });
});

describe('lecture des incidents', () => {
  it('n’interroge pas la base quand rien n’est visible', async () => {
    const repository = { find: jest.fn(), findOne: jest.fn() };
    const incidents = repository as unknown as Repository<Incident>;
    const scope = new IncidentScope(accountsWith(null));

    expect(
      await new ListIncidentsUseCase(incidents, scope).execute(tenant),
    ).toEqual([]);
    expect(
      await new GetIncidentUseCase(incidents, scope).execute(tenant, 'inc-1'),
    ).toEqual({ ok: false, error: { code: 'INCIDENT_NOT_FOUND' } });
    expect(repository.find).not.toHaveBeenCalled();
    expect(repository.findOne).not.toHaveBeenCalled();
  });

  it('cherche l’incident dans le périmètre de l’utilisateur', async () => {
    const findOne = jest.fn().mockResolvedValue(null);
    await new GetIncidentUseCase(
      { findOne } as unknown as Repository<Incident>,
      new IncidentScope(accountsWith(null)),
    ).execute(owner, 'inc-1');
    expect(findOne).toHaveBeenCalledWith(
      expect.objectContaining({ where: { ownerId: 'owner-1', id: 'inc-1' } }),
    );
  });
});

describe('CreateIncidentUseCase', () => {
  const dto: CreateIncidentDto = {
    leaseId: 'lease-1',
    title: 'Fuite',
    category: IncidentCategory.Plumbing,
    urgency: IncidentUrgency.High,
    description: 'L’eau coule depuis hier.',
  };
  const activeLease = Object.assign(new Lease(), {
    id: 'lease-1',
    ownerId: 'owner-1',
    propertyId: 'prop-1',
    tenantId: 'ten-1',
    terminatedAt: null,
  });

  function setup({
    lease = activeLease,
    resolved = account,
  }: { lease?: Lease | null; resolved?: object } = {}) {
    const manager = {
      findOne: jest.fn().mockResolvedValue(lease),
      create: jest.fn((Entity: new () => object, fields: object) =>
        Object.assign(new Entity(), fields),
      ),
      save: jest.fn((entity: object) =>
        Promise.resolve(
          entity instanceof Incident
            ? Object.assign(entity, { id: 'inc-1' })
            : entity,
        ),
      ),
    };
    const dataSource = {
      transaction: (work: (m: typeof manager) => Promise<unknown>) =>
        work(manager),
      getRepository: (entity: unknown) => ({
        findOne: () =>
          Promise.resolve(
            entity === User
              ? { id: 'owner-1', email: 'jean@example.com', firstName: 'Jean' }
              : { name: 'T2 Lyon' },
          ),
      }),
    } as unknown as DataSource;
    const sendNewIncidentEmail = jest.fn().mockResolvedValue(true);
    const notifyUsers = jest.fn().mockResolvedValue(undefined);
    const useCase = new CreateIncidentUseCase(
      dataSource,
      accountsWith(resolved),
      { sendNewIncidentEmail } as unknown as MailService,
      { notifyUsers } as unknown as PushNotificationService,
    );
    return { useCase, manager, sendNewIncidentEmail, notifyUsers };
  }

  it('crée l’incident avec son premier événement et prévient le bailleur', async () => {
    const { useCase, manager, sendNewIncidentEmail, notifyUsers } = setup();

    expect(await useCase.execute('user-1', dto)).toEqual(ok('inc-1'));

    expect(manager.create).toHaveBeenCalledWith(
      Incident,
      expect.objectContaining({
        ownerId: 'owner-1',
        tenantId: 'ten-1',
        status: IncidentStatus.New,
      }),
    );
    expect(manager.create).toHaveBeenCalledWith(
      IncidentEvent,
      expect.objectContaining({
        incidentId: 'inc-1',
        authorName: 'Alice Martin',
      }),
    );
    expect(notifyUsers).toHaveBeenCalledWith(
      ['owner-1'],
      expect.objectContaining({ title: 'Nouvel incident : Fuite' }),
    );
    expect(sendNewIncidentEmail).toHaveBeenCalledWith(
      'jean@example.com',
      expect.objectContaining({ propertyName: 'T2 Lyon' }),
    );
  });

  it('ne cherche le bail que parmi ceux du locataire', async () => {
    const { useCase, manager } = setup();
    await useCase.execute('user-1', dto);
    expect(manager.findOne).toHaveBeenCalledWith(Lease, {
      where: { id: 'lease-1', tenantId: In(['ten-1', 'ten-2']) },
    });
  });

  it.each([
    ['bail introuvable', { lease: null }],
    [
      'bail résilié',
      {
        lease: Object.assign(new Lease(), activeLease, {
          terminatedAt: '2026-01-31',
        }),
      },
    ],
    ['compte sans fiche locataire', { resolved: { user: alice, tenants: [] } }],
  ])('refuse le signalement : %s', async (_cas, options) => {
    const { useCase, manager, sendNewIncidentEmail } = setup(options);
    expect(await useCase.execute('user-1', dto)).toEqual(
      err({ code: 'LEASE_NOT_FOUND' }),
    );
    expect(manager.save).not.toHaveBeenCalled();
    expect(sendNewIncidentEmail).not.toHaveBeenCalled();
  });
});

describe('UpdateIncidentStatusUseCase', () => {
  function setup(status: IncidentStatus) {
    const manager = {
      update: jest.fn(),
      create: jest.fn((_entity: unknown, fields: object) => fields),
      save: jest.fn(),
    };
    const notifyUsers = jest.fn().mockResolvedValue(undefined);
    const useCase = new UpdateIncidentStatusUseCase(
      {
        transaction: (work: (m: typeof manager) => Promise<unknown>) =>
          work(manager),
      } as unknown as DataSource,
      {
        execute: () => Promise.resolve(ok(incident(status))),
      } as unknown as GetIncidentUseCase,
      {
        findOneOrFail: () => Promise.resolve(alice),
      } as unknown as Repository<User>,
      {
        notifyUsers,
        tenantAccountIds: () => Promise.resolve(['user-1']),
      } as unknown as PushNotificationService,
    );
    return { useCase, manager, notifyUsers };
  }
  const to = (status: IncidentStatus, comment?: string) =>
    ({ status, comment }) as UpdateIncidentStatusDto;

  it('avance l’incident, trace le changement et prévient le locataire', async () => {
    const { useCase, manager, notifyUsers } = setup(IncidentStatus.New);
    const result = await useCase.execute(
      owner,
      'inc-1',
      to(IncidentStatus.InProgress),
    );

    expect(result).toEqual(ok('inc-1'));
    expect(manager.update).toHaveBeenCalledWith(
      Incident,
      { id: 'inc-1' },
      { status: IncidentStatus.InProgress },
    );
    expect(manager.save).toHaveBeenCalledWith(
      expect.objectContaining({ comment: 'Statut passé à « en cours ».' }),
    );
    expect(notifyUsers).toHaveBeenCalledWith(['user-1'], expect.anything());
  });

  it('prévient le bailleur quand le locataire annule', async () => {
    const { useCase, notifyUsers } = setup(IncidentStatus.New);
    const result = await useCase.execute(
      tenant,
      'inc-1',
      to(IncidentStatus.Cancelled, 'Réparé tout seul'),
    );
    expect(result.ok).toBe(true);
    expect(notifyUsers).toHaveBeenCalledWith(
      ['owner-1'],
      expect.objectContaining({ body: 'Réparé tout seul' }),
    );
  });

  it.each([
    [
      'le locataire ne peut pas résoudre',
      tenant,
      IncidentStatus.New,
      IncidentStatus.Resolved,
    ],
    [
      'le locataire ne peut plus annuler une prise en charge',
      tenant,
      IncidentStatus.InProgress,
      IncidentStatus.Cancelled,
    ],
    [
      'le bailleur ne revient pas à « nouveau »',
      owner,
      IncidentStatus.InProgress,
      IncidentStatus.New,
    ],
    [
      'le statut doit changer',
      owner,
      IncidentStatus.InProgress,
      IncidentStatus.InProgress,
    ],
  ])('%s', async (_cas, user, from, target) => {
    const { useCase, manager } = setup(from);
    expect(await useCase.execute(user, 'inc-1', to(target))).toEqual(
      err({ code: 'TRANSITION_NOT_ALLOWED' }),
    );
    expect(manager.update).not.toHaveBeenCalled();
  });

  it.each([IncidentStatus.Resolved, IncidentStatus.Cancelled])(
    'un incident %s est clos',
    async (status) => {
      const { useCase } = setup(status);
      expect(
        await useCase.execute(owner, 'inc-1', to(IncidentStatus.InProgress)),
      ).toEqual(err({ code: 'INCIDENT_CLOSED' }));
    },
  );
});
