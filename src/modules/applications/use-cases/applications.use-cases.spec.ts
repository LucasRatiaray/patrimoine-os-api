import { type DataSource, QueryFailedError, type Repository } from 'typeorm';
import type { MailService } from '../../../core/mail/mail.service';
import type { FileStorageService } from '../../../core/storage/file-storage.service';
import { err, ok } from '../../../shared/result';
import type { AuthenticatedUser } from '../../auth/types/authenticated-user';
import type { PushNotificationService } from '../../notifications/services/push-notification.service';
import {
  Property,
  PropertyStatus,
} from '../../properties/entities/property.entity';
import { Tenant } from '../../tenants/entities/tenant.entity';
import { User, UserRole } from '../../users/entities/user.entity';
import type { SubmitApplicationDto } from '../dto/application.dto';
import { ApplicationDocument } from '../entities/application-document.entity';
import { ApplicationStatus } from '../entities/application.enums';
import { RentalApplication } from '../entities/rental-application.entity';
import {
  applicationsToNotify,
  type DocumentsByCategory,
  GetApplicationDocumentUseCase,
  GetApplicationUseCase,
  ListApplicationsUseCase,
  ListListingsUseCase,
  SubmitApplicationUseCase,
  UpdateApplicationStatusUseCase,
} from './applications.use-cases';

const owner: AuthenticatedUser = { id: 'owner-1', role: UserRole.Owner };
const candidate: AuthenticatedUser = { id: 'user-1', role: UserRole.Tenant };
const admin: AuthenticatedUser = { id: 'admin-1', role: UserRole.Admin };

const application = (
  id: string,
  fields: Partial<RentalApplication> = {},
): RentalApplication =>
  Object.assign(new RentalApplication(), {
    id,
    ownerId: 'owner-1',
    propertyId: 'prop-1',
    applicantId: 'user-1',
    applicantFirstName: 'Léa',
    applicantLastName: 'Morel',
    applicantEmail: 'lea@example.com',
    status: ApplicationStatus.Pending,
    ...fields,
  });

const PDF = Buffer.from('%PDF-1.7');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const upload = (originalname: string, buffer: Buffer) => ({
  originalname,
  buffer,
  size: buffer.length,
});

/** Stockage qui numérote les fichiers et retient ceux qu'on efface. */
function fakeStorage() {
  let count = 0;
  return {
    save: jest.fn((folder: string, _content: Buffer, extension: string) =>
      Promise.resolve(`${folder}/${++count}.${extension}`),
    ),
    remove: jest.fn().mockResolvedValue(undefined),
  };
}

describe('applicationsToNotify', () => {
  it('ne prévient qu’une fois le candidat dont le dossier est refusé', () => {
    const refused = application('a1');

    // Refus : le dossier décidé est aussi dans la liste des dossiers fermés.
    expect(applicationsToNotify(refused, [refused]).map((a) => a.id)).toEqual([
      'a1',
    ]);
  });

  it('prévient le candidat accepté et ceux dont le dossier est fermé', () => {
    const accepted = application('a1');
    const others = [application('a2'), application('a3')];

    expect(applicationsToNotify(accepted, others).map((a) => a.id)).toEqual([
      'a1',
      'a2',
      'a3',
    ]);
  });
});

describe('lecture des annonces et des dossiers', () => {
  it('ne propose que les biens publiés et libres', async () => {
    const find = jest.fn().mockResolvedValue([]);
    await new ListListingsUseCase({
      find,
    } as unknown as Repository<Property>).execute();
    expect(find).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { listed: true, status: PropertyStatus.Vacant },
      }),
    );
  });

  it.each([
    ['propriétaire', owner, { ownerId: 'owner-1' }],
    ['candidat', candidate, { applicantId: 'user-1' }],
  ])('limite le %s à ses dossiers', async (_label, user, scope) => {
    const find = jest.fn().mockResolvedValue([]);
    const findOne = jest.fn().mockResolvedValue(null);
    const repository = {
      find,
      findOne,
    } as unknown as Repository<RentalApplication>;

    await new ListApplicationsUseCase(repository).execute(user);
    expect(find).toHaveBeenCalledWith(
      expect.objectContaining({ where: scope }),
    );

    expect(
      await new GetApplicationUseCase(repository).execute(user, 'app-1'),
    ).toEqual(err({ code: 'APPLICATION_NOT_FOUND' }));
    expect(findOne).toHaveBeenCalledWith(
      expect.objectContaining({ where: { ...scope, id: 'app-1' } }),
    );
  });

  it('ne montre aucun dossier à un administrateur', async () => {
    const repository = { find: jest.fn(), findOne: jest.fn() };
    const applications = repository as unknown as Repository<RentalApplication>;

    expect(
      await new ListApplicationsUseCase(applications).execute(admin),
    ).toEqual([]);
    expect(
      await new GetApplicationUseCase(applications).execute(admin, 'app-1'),
    ).toEqual(err({ code: 'APPLICATION_NOT_FOUND' }));
    expect(repository.find).not.toHaveBeenCalled();
    expect(repository.findOne).not.toHaveBeenCalled();
  });
});

describe('GetApplicationDocumentUseCase', () => {
  const document = { id: 'doc-1' } as ApplicationDocument;
  const setup = (visible: boolean, found: ApplicationDocument | null) => {
    const findOne = jest.fn().mockResolvedValue(found);
    const getApplication = {
      execute: jest
        .fn()
        .mockResolvedValue(
          visible
            ? ok(application('app-1'))
            : err({ code: 'APPLICATION_NOT_FOUND' }),
        ),
    } as unknown as GetApplicationUseCase;
    return {
      findOne,
      useCase: new GetApplicationDocumentUseCase(
        { findOne } as unknown as Repository<ApplicationDocument>,
        getApplication,
      ),
    };
  };

  it('ne cherche pas le justificatif d’un dossier inaccessible', async () => {
    const { useCase, findOne } = setup(false, document);
    expect(await useCase.execute(owner, 'app-1', 'doc-1')).toEqual(
      err({ code: 'DOCUMENT_NOT_FOUND' }),
    );
    expect(findOne).not.toHaveBeenCalled();
  });

  it('ne sert que les justificatifs du dossier demandé', async () => {
    const { useCase, findOne } = setup(true, document);
    expect(await useCase.execute(owner, 'app-1', 'doc-1')).toEqual(
      ok(document),
    );
    expect(findOne).toHaveBeenCalledWith({
      where: { id: 'doc-1', applicationId: 'app-1' },
    });

    expect(
      await setup(true, null).useCase.execute(owner, 'app-1', 'doc-2'),
    ).toEqual(err({ code: 'DOCUMENT_NOT_FOUND' }));
  });
});

describe('SubmitApplicationUseCase', () => {
  const dto: SubmitApplicationDto = {
    propertyId: 'prop-1',
    occupation: 'Infirmière',
    monthlyIncome: 2400,
  };
  const files: DocumentsByCategory = {
    identity: [upload('identite.pdf', PDF)],
    residence: [upload('domicile.png', PNG)],
  };
  const listing = {
    id: 'prop-1',
    name: 'T2 Lyon',
    ownerId: 'owner-1',
    owner: { id: 'owner-1', email: 'jean@example.com', firstName: 'Jean' },
  };

  function setup({
    property = listing,
    saveError,
  }: { property?: object | null; saveError?: Error } = {}) {
    const findListing = jest.fn().mockResolvedValue(property);
    const manager = {
      create: jest.fn((Entity: new () => object, fields: object) =>
        Object.assign(new Entity(), fields),
      ),
      save: jest.fn((entity: object) => {
        if (saveError) return Promise.reject(saveError);
        return Promise.resolve(
          entity instanceof RentalApplication
            ? Object.assign(entity, { id: 'app-1' })
            : entity,
        );
      }),
    };
    const dataSource = {
      transaction: (work: (m: typeof manager) => Promise<unknown>) =>
        work(manager),
      getRepository: (entity: unknown) =>
        entity === User
          ? {
              findOneOrFail: () =>
                Promise.resolve({
                  id: 'user-1',
                  firstName: 'Léa',
                  lastName: 'Morel',
                  email: 'Lea@Example.com',
                }),
            }
          : { findOne: findListing },
    } as unknown as DataSource;
    const storage = fakeStorage();
    const sendNewApplicationEmail = jest.fn().mockResolvedValue(true);
    const notifyInApp = jest.fn().mockResolvedValue(undefined);
    const useCase = new SubmitApplicationUseCase(
      dataSource,
      storage as unknown as FileStorageService,
      { sendNewApplicationEmail } as unknown as MailService,
      { notifyInApp } as unknown as PushNotificationService,
    );
    useCase['logger'].log = jest.fn();
    return {
      useCase,
      manager,
      storage,
      findListing,
      sendNewApplicationEmail,
      notifyInApp,
    };
  }

  it('enregistre le dossier, ses justificatifs et prévient le bailleur', async () => {
    const { useCase, manager, sendNewApplicationEmail, notifyInApp } = setup();

    expect(await useCase.execute('user-1', dto, files)).toEqual(ok('app-1'));

    expect(manager.create).toHaveBeenCalledWith(
      RentalApplication,
      expect.objectContaining({
        ownerId: 'owner-1',
        applicantEmail: 'lea@example.com',
        comment: '',
        status: ApplicationStatus.Pending,
      }),
    );
    expect(manager.create).toHaveBeenCalledWith(
      ApplicationDocument,
      expect.objectContaining({
        applicationId: 'app-1',
        category: 'residence',
        storageKey: 'applications/2.png',
        mimeType: 'image/png',
      }),
    );
    expect(notifyInApp).toHaveBeenCalledWith(
      ['owner-1'],
      expect.objectContaining({ title: 'Nouvelle candidature : T2 Lyon' }),
    );
    expect(sendNewApplicationEmail).toHaveBeenCalledWith(
      'jean@example.com',
      expect.objectContaining({ applicantName: 'Léa Morel' }),
    );
  });

  it('exige les justificatifs obligatoires', async () => {
    const { useCase, storage } = setup();
    expect(
      await useCase.execute('user-1', dto, { identity: files.identity }),
    ).toEqual(err({ code: 'MISSING_DOCUMENT', category: 'residence' }));
    expect(storage.save).not.toHaveBeenCalled();
  });

  it('refuse un fichier dont le contenu ne correspond pas à son nom', async () => {
    const { useCase, storage } = setup();
    expect(
      await useCase.execute('user-1', dto, {
        ...files,
        tax: [upload('avis.pdf', Buffer.from('<html></html>'))],
      }),
    ).toEqual(err({ code: 'UNSUPPORTED_FILE_TYPE', fileName: 'avis.pdf' }));
    expect(storage.save).not.toHaveBeenCalled();
  });

  it('refuse une annonce retirée ou déjà louée', async () => {
    const { useCase, storage, findListing } = setup({ property: null });
    expect(await useCase.execute('user-1', dto, files)).toEqual(
      err({ code: 'LISTING_NOT_FOUND' }),
    );
    expect(findListing).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'prop-1', listed: true, status: PropertyStatus.Vacant },
      }),
    );
    expect(storage.save).not.toHaveBeenCalled();
  });

  it('refuse un second dossier en attente et efface ses fichiers', async () => {
    const duplicate = new QueryFailedError('INSERT', [], {
      code: '23505',
    } as unknown as Error);
    const { useCase, storage, sendNewApplicationEmail } = setup({
      saveError: duplicate,
    });

    expect(await useCase.execute('user-1', dto, files)).toEqual(
      err({ code: 'ALREADY_APPLIED' }),
    );
    expect(storage.remove.mock.calls).toEqual([
      ['applications/1.pdf'],
      ['applications/2.png'],
    ]);
    expect(sendNewApplicationEmail).not.toHaveBeenCalled();
  });

  it('efface les fichiers et laisse remonter une panne de la base', async () => {
    const { useCase, storage } = setup({ saveError: new Error('base coupée') });
    await expect(useCase.execute('user-1', dto, files)).rejects.toThrow(
      'base coupée',
    );
    expect(storage.remove).toHaveBeenCalledTimes(2);
  });
});

describe('UpdateApplicationStatusUseCase', () => {
  function setup({
    current = application('app-1'),
    property = { status: PropertyStatus.Vacant, listed: true },
    others = [],
    existingTenant = null,
  }: {
    current?: RentalApplication | null;
    property?: { status: PropertyStatus; listed?: boolean } | null;
    others?: RentalApplication[];
    existingTenant?: { id: string } | null;
  } = {}) {
    const manager = {
      findOne: jest.fn((entity: unknown) =>
        Promise.resolve(
          entity === RentalApplication
            ? current
            : entity === Property
              ? property
              : entity === Tenant
                ? existingTenant
                : { phoneNumber: '0600000000' },
        ),
      ),
      find: jest.fn((entity: unknown) =>
        Promise.resolve(
          entity === ApplicationDocument
            ? [{ storageKey: 'applications/1.pdf' }]
            : // La requête renvoie aussi le dossier qu'on accepte.
              [current, ...others],
        ),
      ),
      create: jest.fn((Entity: new () => object, fields: object) =>
        Object.assign(new Entity(), fields),
      ),
      save: jest.fn((entity: object) =>
        Promise.resolve(
          entity instanceof Tenant
            ? Object.assign(entity, { id: 'ten-new' })
            : entity,
        ),
      ),
      delete: jest.fn().mockResolvedValue(undefined),
      update: jest.fn().mockResolvedValue(undefined),
    };
    const dataSource = {
      transaction: (work: (m: typeof manager) => Promise<unknown>) =>
        work(manager),
      getRepository: () => ({
        find: () => Promise.resolve([{ id: 'prop-1', name: 'T2 Lyon' }]),
      }),
    } as unknown as DataSource;
    const storage = fakeStorage();
    const sendApplicationDecisionEmail = jest.fn().mockResolvedValue(true);
    const notifyInApp = jest.fn().mockResolvedValue(undefined);
    return {
      manager,
      storage,
      notifyInApp,
      sendApplicationDecisionEmail,
      useCase: new UpdateApplicationStatusUseCase(
        dataSource,
        storage as unknown as FileStorageService,
        { sendApplicationDecisionEmail } as unknown as MailService,
        { notifyInApp } as unknown as PushNotificationService,
      ),
    };
  }

  it('accepte un dossier : fiche locataire, annonce retirée, autres refusés', async () => {
    const current = application('app-1');
    const other = application('app-2', {
      applicantId: 'user-2',
      applicantEmail: 'marc@example.com',
    });
    const property = { status: PropertyStatus.Vacant, listed: true };
    const { useCase, manager, storage, sendApplicationDecisionEmail } = setup({
      current,
      property,
      others: [other],
    });

    expect(
      await useCase.execute(owner, 'app-1', {
        status: ApplicationStatus.Accepted,
      }),
    ).toEqual(ok('app-1'));

    expect(current).toMatchObject({
      status: ApplicationStatus.Accepted,
      tenantId: 'ten-new',
    });
    expect(manager.create).toHaveBeenCalledWith(
      Tenant,
      expect.objectContaining({
        email: 'lea@example.com',
        phone: '0600000000',
      }),
    );
    expect(property.listed).toBe(false);
    expect(other.status).toBe(ApplicationStatus.Rejected);
    // Les justificatifs du dossier accepté sont gardés.
    expect(manager.update).toHaveBeenCalledWith(
      RentalApplication,
      { id: expect.objectContaining({ value: ['app-2'] }) as unknown },
      expect.anything(),
    );
    expect(storage.remove).toHaveBeenCalledWith('applications/1.pdf');
    expect(sendApplicationDecisionEmail.mock.calls).toEqual([
      ['lea@example.com', expect.objectContaining({ accepted: true })],
      ['marc@example.com', expect.objectContaining({ accepted: false })],
    ]);
  });

  it('réutilise la fiche locataire qui a déjà cette adresse', async () => {
    const current = application('app-1');
    const { useCase, manager } = setup({
      current,
      existingTenant: { id: 'ten-1' },
    });
    await useCase.execute(owner, 'app-1', {
      status: ApplicationStatus.Accepted,
    });
    expect(current.tenantId).toBe('ten-1');
    expect(manager.create).not.toHaveBeenCalled();
  });

  it('refuse un dossier, efface ses justificatifs et prévient une seule fois', async () => {
    const { useCase, storage, notifyInApp, sendApplicationDecisionEmail } =
      setup();
    await useCase.execute(owner, 'app-1', {
      status: ApplicationStatus.Rejected,
    });
    expect(storage.remove).toHaveBeenCalledWith('applications/1.pdf');
    expect(notifyInApp).toHaveBeenCalledTimes(1);
    expect(sendApplicationDecisionEmail).toHaveBeenCalledTimes(1);
  });

  it('laisse le candidat retirer son dossier, sans lui écrire', async () => {
    const current = application('app-1');
    const { useCase, storage, sendApplicationDecisionEmail } = setup({
      current,
    });
    await useCase.execute(candidate, 'app-1', {
      status: ApplicationStatus.Withdrawn,
    });
    expect(current.status).toBe(ApplicationStatus.Withdrawn);
    expect(storage.remove).toHaveBeenCalledWith('applications/1.pdf');
    expect(sendApplicationDecisionEmail).not.toHaveBeenCalled();
  });

  it.each([
    ['le candidat s’accepte', candidate, ApplicationStatus.Accepted],
    ['le candidat se refuse', candidate, ApplicationStatus.Rejected],
    ['le bailleur retire', owner, ApplicationStatus.Withdrawn],
  ] as const)('interdit que %s', async (_label, user, status) => {
    const current = application('app-1');
    const { useCase, manager } = setup({ current });
    expect(await useCase.execute(user, 'app-1', { status })).toEqual(
      err({ code: 'TRANSITION_NOT_ALLOWED' }),
    );
    expect(current.status).toBe(ApplicationStatus.Pending);
    expect(manager.save).not.toHaveBeenCalled();
  });

  it.each([
    ['dossier introuvable', { current: null }, 'APPLICATION_NOT_FOUND'],
    [
      'dossier déjà traité',
      {
        current: application('app-1', { status: ApplicationStatus.Rejected }),
      },
      'APPLICATION_CLOSED',
    ],
    ['bien supprimé', { property: null }, 'PROPERTY_NOT_AVAILABLE'],
    [
      'bien déjà loué',
      { property: { status: PropertyStatus.Occupied } },
      'PROPERTY_NOT_AVAILABLE',
    ],
  ])('refuse d’accepter : %s', async (_label, options, code) => {
    const { useCase, manager } = setup(options);
    expect(
      await useCase.execute(owner, 'app-1', {
        status: ApplicationStatus.Accepted,
      }),
    ).toEqual(err({ code }));
    expect(manager.save).not.toHaveBeenCalled();
  });

  it('ne trouve aucun dossier pour un administrateur', async () => {
    const { useCase, manager } = setup();
    expect(
      await useCase.execute(admin, 'app-1', {
        status: ApplicationStatus.Accepted,
      }),
    ).toEqual(err({ code: 'APPLICATION_NOT_FOUND' }));
    expect(manager.findOne).not.toHaveBeenCalled();
  });
});
