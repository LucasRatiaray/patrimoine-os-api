import type { HttpException } from '@nestjs/common';
import { Readable } from 'node:stream';
import type { FileStorageService } from '../../core/storage/file-storage.service';
import { err, ok } from '../../shared/result';
import type { AuthenticatedUser } from '../auth/types/authenticated-user';
import type { GetListingPhotoUseCase } from '../properties/use-cases/property-files.use-cases';
import { UserRole } from '../users/entities/user.entity';
import { ApplicationsController } from './applications.controller';
import type { SubmitApplicationDto } from './dto/application.dto';
import {
  ApplicationDocumentCategory,
  ApplicationStatus,
} from './entities/application.enums';
import { RentalApplication } from './entities/rental-application.entity';
import type {
  GetApplicationDocumentUseCase,
  GetApplicationUseCase,
  ListApplicationsUseCase,
  ListListingsUseCase,
  SubmitApplicationUseCase,
  UpdateApplicationStatusUseCase,
} from './use-cases/applications.use-cases';

const candidate: AuthenticatedUser = { id: 'user-1', role: UserRole.Tenant };
const createdAt = new Date('2026-12-01T10:00:00Z');
const application = Object.assign(new RentalApplication(), {
  id: 'app-1',
  propertyId: 'prop-1',
  property: {
    name: 'T2 Lyon',
    address: '1 rue X',
    monthlyRent: 700,
    charges: 50,
  },
  applicantFirstName: 'Léa',
  applicantLastName: 'Morel',
  applicantEmail: 'lea@example.com',
  occupation: 'Infirmière',
  monthlyIncome: 2400,
  comment: '',
  status: ApplicationStatus.Pending,
  decidedAt: null,
  tenantId: null,
  documentsPurgedAt: null,
  createdAt,
  documents: ['tax', 'identity'].map((category) => ({
    id: `doc-${category}`,
    category,
    originalName: `${category}.pdf`,
    mimeType: 'application/pdf',
    sizeBytes: 10,
    createdAt,
  })),
});

function setup() {
  const execute = () => jest.fn();
  const mocks = {
    listings: execute(),
    list: execute().mockResolvedValue([application]),
    get: execute().mockResolvedValue(ok(application)),
    submit: execute(),
    update: execute(),
    document: execute(),
    photo: execute(),
    open: jest.fn(() => Readable.from(['contenu'])),
  };
  const as = <T>(mock: jest.Mock) => ({ execute: mock }) as unknown as T;
  const controller = new ApplicationsController(
    as<ListListingsUseCase>(mocks.listings),
    as<ListApplicationsUseCase>(mocks.list),
    as<GetApplicationUseCase>(mocks.get),
    as<SubmitApplicationUseCase>(mocks.submit),
    as<UpdateApplicationStatusUseCase>(mocks.update),
    as<GetApplicationDocumentUseCase>(mocks.document),
    as<GetListingPhotoUseCase>(mocks.photo),
    { open: mocks.open } as unknown as FileStorageService,
  );
  return { controller, ...mocks };
}

/** Statut et message de l'exception HTTP levée. */
const refusal = (promise: Promise<unknown>) =>
  promise.then(
    () => {
      throw new Error('une exception était attendue');
    },
    (error: HttpException) => [error.getStatus(), error.message],
  );

describe('ApplicationsController', () => {
  const dto = { propertyId: 'prop-1' } as SubmitApplicationDto;

  it('présente un dossier, justificatifs triés et sans clé de stockage', async () => {
    const { controller } = setup();
    const [response] = await controller.list(candidate);
    expect(response).toMatchObject({
      applicantName: 'Léa Morel',
      propertyName: 'T2 Lyon',
      submittedAt: '2026-12-01T10:00:00.000Z',
      documentsPurged: false,
      comment: undefined,
    });
    expect(response.documents.map((d) => d.url)).toEqual([
      '/applications/app-1/documents/doc-identity',
      '/applications/app-1/documents/doc-tax',
    ]);
    expect(JSON.stringify(response)).not.toContain('storageKey');
  });

  it('ne montre aux candidats ni documents ni nom complet du bailleur', async () => {
    const { controller, listings } = setup();
    const file = (id: string, kind: string) => ({ id, kind, createdAt });
    listings.mockResolvedValue([
      {
        id: 'prop-1',
        name: 'T2 Lyon',
        photos: [],
        imageUrl: null,
        owner: { firstName: 'Jean', lastName: 'Dupont' },
        files: [file('photo-1', 'photo'), file('bail', 'document')],
      },
    ]);
    const [listing] = await controller.listings();
    expect(listing.uploadedPhotos.map((p) => p.url)).toEqual([
      '/listings/prop-1/photos/photo-1',
    ]);
    expect(listing.ownerFirstName).toBe('Jean');
    expect(JSON.stringify(listing)).not.toContain('Dupont');
  });

  it('renvoie le dossier déposé', async () => {
    const { controller, submit } = setup();
    submit.mockResolvedValue(ok('app-1'));
    await expect(
      controller.submit(candidate, dto, undefined),
    ).resolves.toMatchObject({ id: 'app-1' });
    expect(submit).toHaveBeenCalledWith('user-1', dto, {});
  });

  it.each([
    [
      {
        code: 'MISSING_DOCUMENT',
        category: ApplicationDocumentCategory.Identity,
      },
      400,
      'Joignez la pièce d’identité.',
    ],
    [
      { code: 'UNSUPPORTED_FILE_TYPE', fileName: 'a.exe' },
      400,
      '« a.exe » n’est ni une image (JPEG, PNG, WebP) ni un PDF.',
    ],
    [
      { code: 'LISTING_NOT_FOUND' },
      404,
      'Cette annonce n’existe pas ou n’accepte plus de candidatures.',
    ],
    [
      { code: 'ALREADY_APPLIED' },
      409,
      'Vous avez déjà un dossier en attente pour ce bien.',
    ],
  ])('explique le refus d’un dépôt %j', async (error, status, message) => {
    const { controller, submit } = setup();
    submit.mockResolvedValue(err(error));
    expect(await refusal(controller.submit(candidate, dto, {}))).toEqual([
      status,
      message,
    ]);
  });

  it.each([
    ['APPLICATION_NOT_FOUND', 404],
    ['TRANSITION_NOT_ALLOWED', 403],
    ['APPLICATION_CLOSED', 409],
    ['PROPERTY_NOT_AVAILABLE', 409],
  ])('traduit le refus de décision %s', async (code, status) => {
    const { controller, update } = setup();
    update.mockResolvedValue(err({ code }));
    const [received] = await refusal(
      controller.changeStatus(candidate, 'app-1', {
        status: ApplicationStatus.Withdrawn,
      }),
    );
    expect(received).toBe(status);
  });

  it('renvoie le dossier après la décision', async () => {
    const { controller, update } = setup();
    update.mockResolvedValue(ok('app-1'));
    await expect(
      controller.changeStatus(candidate, 'app-1', {
        status: ApplicationStatus.Withdrawn,
      }),
    ).resolves.toMatchObject({ id: 'app-1' });
  });

  it('télécharge un justificatif sans l’ouvrir dans le navigateur', async () => {
    const { controller, document, open } = setup();
    document.mockResolvedValue(
      ok({
        storageKey: 'applications/1.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 7,
        originalName: 'avis d’impôt.pdf',
      }),
    );
    const file = await controller.download(candidate, 'app-1', 'doc-1');
    expect(open).toHaveBeenCalledWith('applications/1.pdf');
    expect(file.getHeaders()).toEqual({
      type: 'application/pdf',
      length: 7,
      disposition:
        "attachment; filename*=UTF-8''avis%20d%E2%80%99imp%C3%B4t.pdf",
    });
  });

  it('sert la photo d’une annonce', async () => {
    const { controller, photo } = setup();
    photo.mockResolvedValue(
      ok({
        storageKey: 'properties/1.jpg',
        mimeType: 'image/jpeg',
        sizeBytes: 7,
        originalName: 'salon.jpg',
      }),
    );
    const file = await controller.listingPhoto('prop-1', 'file-1');
    expect(file.getHeaders().type).toBe('image/jpeg');
  });

  it('répond 404 pour ce qui est introuvable, sans ouvrir de fichier', async () => {
    const { controller, get, document, photo, open } = setup();
    for (const mock of [get, document, photo]) {
      mock.mockResolvedValue(err({ code: 'INTROUVABLE' }));
    }
    for (const request of [
      controller.findOne(candidate, 'app-9'),
      controller.download(candidate, 'app-1', 'doc-9'),
      controller.listingPhoto('prop-1', 'file-9'),
    ]) {
      expect((await refusal(request))[0]).toBe(404);
    }
    expect(open).not.toHaveBeenCalled();
  });
});
