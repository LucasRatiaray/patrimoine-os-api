import type { HttpException } from '@nestjs/common';
import { Readable } from 'node:stream';
import type { FileStorageService } from '../../../core/storage/file-storage.service';
import { err, ok } from '../../../shared/result';
import type { AuthenticatedUser } from '../../auth/types/authenticated-user';
import { UserRole } from '../../users/entities/user.entity';
import type { CreateComparisonDto } from '../dto/create-comparison.dto';
import type { CreatePropertyDto } from '../dto/create-property.dto';
import type { ListPropertiesQueryDto } from '../dto/list-properties-query.dto';
import { PropertyFileKind } from '../entities/property-file.entity';
import { Property, PropertyStatus } from '../entities/property.entity';
import { PropertiesController } from './properties.controller';

const owner: AuthenticatedUser = { id: 'owner-1', role: UserRole.Owner };
const createdAt = new Date('2026-12-01T10:00:00Z');
const property = (id = 'prop-1') =>
  Object.assign(new Property(), {
    id,
    name: 'T2 Lyon',
    address: '1 rue X',
    status: PropertyStatus.Vacant,
    latitude: 45.7,
    longitude: 4.8,
    imageUrl: null,
    photos: [],
    createdAt,
  });

const refusal = (promise: Promise<unknown>) =>
  promise.then(
    () => {
      throw new Error('une exception était attendue');
    },
    (error: HttpException) => [error.getStatus(), error.message],
  );

function setup() {
  const mocks = {
    list: jest.fn(),
    get: jest.fn().mockResolvedValue(ok(property())),
    create: jest.fn(),
    update: jest.fn(),
    remove: jest.fn(),
    addFiles: jest.fn(),
    getFile: jest.fn(),
    deleteFile: jest.fn(),
    addComparison: jest.fn(),
    getComparison: jest.fn(),
    deleteComparison: jest.fn(),
    history: jest.fn(),
    leases: jest.fn().mockResolvedValue(new Map()),
    files: jest.fn().mockResolvedValue(new Map()),
    comparisons: jest.fn().mockResolvedValue(new Map()),
    open: jest.fn(() => Readable.from(['contenu'])),
  };
  const useCase = (execute: jest.Mock) => ({ execute }) as never;
  const reader = (byProperty: jest.Mock) => ({ byProperty }) as never;
  const controller = new PropertiesController(
    useCase(mocks.list),
    useCase(mocks.get),
    useCase(mocks.create),
    useCase(mocks.update),
    useCase(mocks.remove),
    reader(mocks.leases),
    reader(mocks.files),
    useCase(mocks.addFiles),
    useCase(mocks.getFile),
    useCase(mocks.deleteFile),
    { open: mocks.open } as unknown as FileStorageService,
    reader(mocks.comparisons),
    useCase(mocks.addComparison),
    useCase(mocks.getComparison),
    useCase(mocks.deleteComparison),
    useCase(mocks.history),
  );
  return { controller, ...mocks };
}

describe('PropertiesController - biens', () => {
  it('renvoie l’historique du bien, ou 404 si le bien est introuvable', async () => {
    const { controller, history } = setup();
    history.mockResolvedValueOnce(ok([{ id: 'repair-1' }]));
    expect(await controller.history(owner, 'prop-1')).toEqual([
      { id: 'repair-1' },
    ]);
    expect(history).toHaveBeenCalledWith('owner-1', 'prop-1');

    history.mockResolvedValueOnce(err({ code: 'PROPERTY_NOT_FOUND' }));
    expect(await refusal(controller.history(owner, 'prop-1'))).toEqual([
      404,
      'Bien introuvable.',
    ]);
  });

  it('complète chaque bien de la page avec son bail, ses fichiers et ses comparatifs', async () => {
    const { controller, list, leases, files, comparisons } = setup();
    list.mockResolvedValue({
      properties: [property('prop-1'), property('prop-2')],
      total: 2,
      page: 1,
      limit: 20,
      totalPages: 1,
    });
    leases.mockResolvedValue(
      new Map([
        [
          'prop-1',
          {
            tenant: { firstName: 'Alice', lastName: 'Martin' },
            startDate: '2026-01-01',
            durationLabel: '3 ans',
          },
        ],
      ]),
    );
    files.mockResolvedValue(
      new Map([
        ['prop-1', [{ id: 'file-1', kind: PropertyFileKind.Photo, createdAt }]],
      ]),
    );
    comparisons.mockResolvedValue(
      new Map([
        [
          'prop-2',
          [{ id: 'cmp-1', propertyId: 'prop-2', doneOn: null, createdAt }],
        ],
      ]),
    );

    const page = await controller.list(owner, {} as ListPropertiesQueryDto);
    expect(page.total).toBe(2);
    const [first, second] = page.properties;
    expect(first).toMatchObject({
      tenantName: 'Alice Martin',
      leaseStart: '2026-01-01',
      coordinates: { lat: 45.7, lng: 4.8 },
      files: [{ url: '/properties/prop-1/files/file-1' }],
      comparisons: [],
    });
    expect(second).toMatchObject({
      tenantName: undefined,
      files: [],
      comparisons: [
        {
          date: '2026-12-01',
          beforeUrl: '/properties/prop-2/comparisons/cmp-1/before',
        },
      ],
    });
  });

  it('crée, modifie et supprime un bien', async () => {
    const { controller, create, update, remove } = setup();
    create.mockResolvedValue(ok(property()));
    update.mockResolvedValue(ok(property()));
    remove.mockResolvedValue(ok(undefined));

    await expect(
      controller.create(owner, {} as CreatePropertyDto),
    ).resolves.toMatchObject({ id: 'prop-1' });
    await expect(controller.update(owner, 'prop-1', {})).resolves.toMatchObject(
      { id: 'prop-1' },
    );
    await expect(controller.remove(owner, 'prop-1')).resolves.toBeUndefined();
  });

  it('répond 404 pour un bien introuvable', async () => {
    const { controller, get, update, remove } = setup();
    for (const mock of [get, update, remove]) {
      mock.mockResolvedValue(err({ code: 'PROPERTY_NOT_FOUND' }));
    }
    for (const request of [
      controller.findOne(owner, 'prop-9'),
      controller.update(owner, 'prop-9', {}),
      controller.remove(owner, 'prop-9'),
    ]) {
      expect(await refusal(request)).toEqual([404, 'Bien introuvable.']);
    }
  });

  it('réserve le statut « occupé » aux baux', async () => {
    const { controller, create, remove } = setup();
    create.mockResolvedValue(err({ code: 'STATUS_MANAGED_BY_LEASE' }));
    remove.mockResolvedValue(err({ code: 'PROPERTY_HAS_ACTIVE_LEASE' }));
    expect(
      await refusal(controller.create(owner, {} as CreatePropertyDto)),
    ).toEqual([409, expect.stringContaining('suit les baux') as string]);
    expect(await refusal(controller.remove(owner, 'prop-1'))).toEqual([
      409,
      expect.stringContaining('résiliez-le') as string,
    ]);
  });
});

describe('PropertiesController - fichiers', () => {
  const photo = PropertyFileKind.Photo;
  const document = PropertyFileKind.Document;

  it('renvoie le bien après un dépôt', async () => {
    const { controller, addFiles } = setup();
    addFiles.mockResolvedValue(ok(undefined));
    await expect(
      controller.upload(owner, 'prop-1', { kind: photo }, undefined),
    ).resolves.toMatchObject({ id: 'prop-1' });
    expect(addFiles).toHaveBeenCalledWith('owner-1', 'prop-1', photo, []);
  });

  it.each([
    [{ code: 'NO_FILE' }, 400, 'Aucun fichier reçu'],
    [
      { code: 'UNSUPPORTED_FILE_TYPE', fileName: 'a.pdf', kind: photo },
      400,
      'n’est pas une image',
    ],
    [
      { code: 'UNSUPPORTED_FILE_TYPE', fileName: 'a.exe', kind: document },
      400,
      'n’est ni un PDF ni une image',
    ],
    [{ code: 'PROPERTY_NOT_FOUND' }, 404, 'Bien introuvable'],
    [
      { code: 'TOO_MANY_FILES', kind: photo, remaining: 1 },
      409,
      'Limite de 20 photos par bien : encore 1',
    ],
    [
      { code: 'TOO_MANY_FILES', kind: document, remaining: 0 },
      409,
      'Limite de 30 documents par bien : encore 0',
    ],
  ])('explique le refus %j', async (error, status, message) => {
    const { controller, addFiles } = setup();
    addFiles.mockResolvedValue(err(error));
    expect(
      await refusal(controller.upload(owner, 'prop-1', { kind: photo }, [])),
    ).toEqual([status, expect.stringContaining(message) as string]);
  });

  it('sert puis supprime un fichier', async () => {
    const { controller, getFile, deleteFile, open } = setup();
    getFile.mockResolvedValue(
      ok({
        storageKey: 'properties/1.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 7,
        originalName: 'bail signé.pdf',
      }),
    );
    deleteFile.mockResolvedValue(ok(undefined));

    const file = await controller.download(owner, 'prop-1', 'file-1');
    expect(file.getHeaders().disposition).toBe(
      "inline; filename*=UTF-8''bail%20sign%C3%A9.pdf",
    );
    expect(open).toHaveBeenCalledWith('properties/1.pdf');
    await expect(
      controller.removeFile(owner, 'prop-1', 'file-1'),
    ).resolves.toBeUndefined();
  });

  it('répond 404 pour un fichier introuvable', async () => {
    const { controller, getFile, deleteFile, open } = setup();
    getFile.mockResolvedValue(err({ code: 'FILE_NOT_FOUND' }));
    deleteFile.mockResolvedValue(err({ code: 'FILE_NOT_FOUND' }));
    for (const request of [
      controller.download(owner, 'prop-1', 'file-9'),
      controller.removeFile(owner, 'prop-1', 'file-9'),
    ]) {
      expect(await refusal(request)).toEqual([404, 'Fichier introuvable.']);
    }
    expect(open).not.toHaveBeenCalled();
  });
});

describe('PropertiesController - comparatifs', () => {
  const dto = { title: 'Cuisine', category: 'Peinture' } as CreateComparisonDto;
  const image = { originalname: 'a.jpg' } as Express.Multer.File;

  it('transmet une photo de chaque côté', async () => {
    const { controller, addComparison } = setup();
    addComparison.mockResolvedValue(ok('cmp-1'));
    await controller.createComparison(owner, 'prop-1', dto, {
      before: [image],
      after: [image],
    });
    expect(addComparison).toHaveBeenCalledWith(
      'owner-1',
      'prop-1',
      dto,
      image,
      image,
    );
  });

  it.each([
    [
      { code: 'MISSING_IMAGE', side: 'before' },
      400,
      'La photo « avant » est requise',
    ],
    [
      { code: 'UNSUPPORTED_FILE_TYPE', side: 'after' },
      400,
      'La photo « après » n’est pas une image',
    ],
    [{ code: 'PROPERTY_NOT_FOUND' }, 404, 'Bien introuvable'],
    [{ code: 'TOO_MANY_COMPARISONS' }, 409, 'Limite de 20 comparatifs'],
  ])('explique le refus %j', async (error, status, message) => {
    const { controller, addComparison } = setup();
    addComparison.mockResolvedValue(err(error));
    expect(
      await refusal(
        controller.createComparison(owner, 'prop-1', dto, undefined),
      ),
    ).toEqual([status, expect.stringContaining(message) as string]);
  });

  it('sert la photo demandée et refuse un côté inconnu', async () => {
    const { controller, getComparison, open } = setup();
    getComparison.mockResolvedValue(
      ok({
        beforeStorageKey: 'comparisons/1.jpg',
        beforeMimeType: 'image/jpeg',
        beforeSizeBytes: 7,
      }),
    );
    const file = await controller.comparisonImage(
      owner,
      'prop-1',
      'cmp-1',
      'before',
    );
    expect(file.getHeaders().disposition).toBe('inline; filename="avant.jpg"');
    expect(open).toHaveBeenCalledWith('comparisons/1.jpg');

    getComparison.mockClear();
    expect(
      await refusal(
        controller.comparisonImage(owner, 'prop-1', 'cmp-1', 'milieu'),
      ),
    ).toEqual([404, 'Comparatif introuvable.']);
    expect(getComparison).not.toHaveBeenCalled();
  });

  it('supprime un comparatif, ou répond 404', async () => {
    const { controller, getComparison, deleteComparison } = setup();
    deleteComparison.mockResolvedValueOnce(ok(undefined));
    await expect(
      controller.removeComparison(owner, 'prop-1', 'cmp-1'),
    ).resolves.toBeUndefined();

    const missing = err({ code: 'COMPARISON_NOT_FOUND' });
    deleteComparison.mockResolvedValue(missing);
    getComparison.mockResolvedValue(missing);
    for (const request of [
      controller.removeComparison(owner, 'prop-1', 'cmp-9'),
      controller.comparisonImage(owner, 'prop-1', 'cmp-9', 'after'),
    ]) {
      expect((await refusal(request))[0]).toBe(404);
    }
  });
});
