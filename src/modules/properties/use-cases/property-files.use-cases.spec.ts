import type { DataSource, Repository } from 'typeorm';
import type { FileStorageService } from '../../../core/storage/file-storage.service';
import { err, ok } from '../../../shared/result';
import { PropertyComparison } from '../entities/property-comparison.entity';
import {
  PropertyFile,
  PropertyFileKind,
} from '../entities/property-file.entity';
import { PropertyStatus } from '../entities/property.entity';
import {
  AddComparisonUseCase,
  DeleteComparisonUseCase,
  GetComparisonUseCase,
  MAX_COMPARISONS_PER_PROPERTY,
  PropertyComparisonsReader,
} from './property-comparisons.use-cases';
import {
  AddPropertyFilesUseCase,
  DeletePropertyFileUseCase,
  GetListingPhotoUseCase,
  GetPropertyFileUseCase,
  MAX_FILES_PER_KIND,
  PropertyFilesReader,
} from './property-files.use-cases';

const upload = (originalname: string, buffer: Buffer) => ({
  originalname,
  buffer,
  size: buffer.length,
});
const pdf = upload('bail.pdf', Buffer.from('%PDF-1.7'));
const jpeg = upload('salon.jpg', Buffer.from([0xff, 0xd8, 0xff, 0xe0]));
const html = upload('piege.jpg', Buffer.from('<script></script>'));

/** Base et stockage simulés, avec ce qui existe déjà sur le bien. */
function setup({
  owned = true,
  locked = true,
  existing = 0,
  saveError,
}: {
  owned?: boolean;
  /** Bien encore présent au moment de poser le verrou. */
  locked?: boolean;
  existing?: number;
  saveError?: Error;
} = {}) {
  const manager = {
    findOne: jest.fn().mockResolvedValue(locked ? { id: 'prop-1' } : null),
    count: jest.fn().mockResolvedValue(existing),
    create: jest.fn((Entity: new () => object, fields: object) =>
      Object.assign(new Entity(), { id: 'new-1' }, fields),
    ),
    save: jest.fn((entity: object) =>
      saveError ? Promise.reject(saveError) : Promise.resolve(entity),
    ),
  };
  const exists = jest.fn().mockResolvedValue(owned);
  const dataSource = {
    transaction: (work: (m: typeof manager) => Promise<unknown>) =>
      work(manager),
    getRepository: () => ({ exists }),
  } as unknown as DataSource;
  let count = 0;
  const storage = {
    save: jest.fn((folder: string, _content: Buffer, extension: string) =>
      Promise.resolve(`${folder}/${++count}.${extension}`),
    ),
    remove: jest.fn().mockResolvedValue(undefined),
  };
  return {
    manager,
    exists,
    storage,
    dataSource,
    fileStorage: storage as unknown as FileStorageService,
  };
}

describe('AddPropertyFilesUseCase', () => {
  const add = (
    context: ReturnType<typeof setup>,
    kind: PropertyFileKind,
    files: (typeof pdf)[],
  ) =>
    new AddPropertyFilesUseCase(
      context.dataSource,
      context.fileStorage,
    ).execute('owner-1', 'prop-1', kind, files);

  it('enregistre les photos dans l’ordre du dépôt', async () => {
    const context = setup();
    expect(await add(context, PropertyFileKind.Photo, [jpeg, jpeg])).toEqual(
      ok(undefined),
    );

    const [[saved]] = context.manager.save.mock.calls as unknown as [
      [PropertyFile[]],
    ];
    expect(saved.map((f) => f.storageKey)).toEqual([
      'properties/1.jpg',
      'properties/2.jpg',
    ]);
    expect(saved[0].createdAt < saved[1].createdAt).toBe(true);
    expect(context.storage.remove).not.toHaveBeenCalled();
  });

  it('accepte un PDF comme document, mais pas comme photo', async () => {
    expect(await add(setup(), PropertyFileKind.Document, [pdf])).toEqual(
      ok(undefined),
    );
    expect(await add(setup(), PropertyFileKind.Photo, [pdf])).toEqual(
      err({
        code: 'UNSUPPORTED_FILE_TYPE',
        fileName: 'bail.pdf',
        kind: PropertyFileKind.Photo,
      }),
    );
  });

  it('refuse tout l’envoi si un fichier n’est pas reconnu', async () => {
    const context = setup();
    expect(
      await add(context, PropertyFileKind.Photo, [jpeg, html]),
    ).toMatchObject({
      ok: false,
      error: { code: 'UNSUPPORTED_FILE_TYPE', fileName: 'piege.jpg' },
    });
    expect(context.storage.save).not.toHaveBeenCalled();
  });

  it('refuse un envoi vide', async () => {
    expect(await add(setup(), PropertyFileKind.Photo, [])).toEqual(
      err({ code: 'NO_FILE' }),
    );
  });

  it('n’écrit rien sur le bien d’un autre propriétaire', async () => {
    const context = setup({ owned: false });
    expect(await add(context, PropertyFileKind.Photo, [jpeg])).toEqual(
      err({ code: 'PROPERTY_NOT_FOUND' }),
    );
    expect(context.exists).toHaveBeenCalledWith({
      where: { id: 'prop-1', ownerId: 'owner-1' },
    });
    expect(context.storage.save).not.toHaveBeenCalled();
  });

  it('efface les fichiers écrits quand la limite est dépassée', async () => {
    const context = setup({
      existing: MAX_FILES_PER_KIND[PropertyFileKind.Photo] - 1,
    });
    expect(await add(context, PropertyFileKind.Photo, [jpeg, jpeg])).toEqual(
      err({
        code: 'TOO_MANY_FILES',
        kind: PropertyFileKind.Photo,
        remaining: 1,
      }),
    );
    expect(context.storage.remove.mock.calls).toEqual([
      ['properties/1.jpg'],
      ['properties/2.jpg'],
    ]);
  });

  it('efface les fichiers si le bien disparaît ou si la base échoue', async () => {
    const deleted = setup({ locked: false });
    expect(await add(deleted, PropertyFileKind.Photo, [jpeg])).toEqual(
      err({ code: 'PROPERTY_NOT_FOUND' }),
    );
    expect(deleted.storage.remove).toHaveBeenCalledWith('properties/1.jpg');

    const broken = setup({ saveError: new Error('base coupée') });
    await expect(add(broken, PropertyFileKind.Photo, [jpeg])).rejects.toThrow(
      'base coupée',
    );
    expect(broken.storage.remove).toHaveBeenCalledWith('properties/1.jpg');
  });
});

describe('lecture et suppression des fichiers', () => {
  const file = Object.assign(new PropertyFile(), {
    id: 'file-1',
    propertyId: 'prop-1',
    storageKey: 'properties/1.jpg',
  });
  const repository = (found: PropertyFile | null) => ({
    findOne: jest.fn().mockResolvedValue(found),
    delete: jest.fn().mockResolvedValue(undefined),
  });

  it('cherche le fichier parmi les biens du propriétaire', async () => {
    const files = repository(file);
    const useCase = new GetPropertyFileUseCase(
      files as unknown as Repository<PropertyFile>,
    );
    expect(await useCase.execute('owner-1', 'prop-1', 'file-1')).toEqual(
      ok(file),
    );
    expect(files.findOne).toHaveBeenCalledWith({
      where: {
        id: 'file-1',
        propertyId: 'prop-1',
        property: { ownerId: 'owner-1' },
      },
    });
  });

  it('supprime la ligne puis le contenu, sauf si le fichier est introuvable', async () => {
    const remove = (found: PropertyFile | null) => {
      const files = repository(found);
      const { storage, fileStorage } = setup();
      const typed = files as unknown as Repository<PropertyFile>;
      const result = new DeletePropertyFileUseCase(
        typed,
        new GetPropertyFileUseCase(typed),
        fileStorage,
      ).execute('owner-1', 'prop-1', 'file-1');
      return { files, storage, result };
    };

    const done = remove(file);
    expect(await done.result).toEqual(ok(undefined));
    expect(done.files.delete).toHaveBeenCalledWith({ id: 'file-1' });
    expect(done.storage.remove).toHaveBeenCalledWith('properties/1.jpg');

    const missing = remove(null);
    expect(await missing.result).toEqual(err({ code: 'FILE_NOT_FOUND' }));
    expect(missing.files.delete).not.toHaveBeenCalled();
    expect(missing.storage.remove).not.toHaveBeenCalled();
  });

  it('ne sert aux candidats que les photos d’une annonce publiée', async () => {
    const files = repository(null);
    expect(
      await new GetListingPhotoUseCase(
        files as unknown as Repository<PropertyFile>,
      ).execute('prop-1', 'file-1'),
    ).toEqual(err({ code: 'FILE_NOT_FOUND' }));
    expect(files.findOne).toHaveBeenCalledWith({
      where: {
        id: 'file-1',
        propertyId: 'prop-1',
        kind: PropertyFileKind.Photo,
        property: { listed: true, status: PropertyStatus.Vacant },
      },
    });
  });

  it('regroupe les fichiers par bien, sans requête inutile', async () => {
    const other = Object.assign(new PropertyFile(), { propertyId: 'prop-2' });
    const second = Object.assign(new PropertyFile(), { propertyId: 'prop-1' });
    const query = {
      where: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue([file, other, second]),
    };
    const createQueryBuilder = jest.fn(() => query);
    const reader = new PropertyFilesReader({
      createQueryBuilder,
    } as unknown as Repository<PropertyFile>);

    expect(await reader.byProperty([])).toEqual(new Map());
    expect(createQueryBuilder).not.toHaveBeenCalled();

    const grouped = await reader.byProperty(['prop-1', 'prop-2']);
    expect(grouped.get('prop-1')).toEqual([file, second]);
    expect(grouped.get('prop-2')).toEqual([other]);
  });
});

describe('AddComparisonUseCase', () => {
  const input = { title: 'Cuisine', category: 'Peinture' };
  const add = (
    context: ReturnType<typeof setup>,
    before: typeof pdf | undefined,
    after: typeof pdf | undefined,
  ) =>
    new AddComparisonUseCase(context.dataSource, context.fileStorage).execute(
      'owner-1',
      'prop-1',
      input,
      before,
      after,
    );

  it('enregistre la photo avant et la photo après', async () => {
    const context = setup();
    expect(await add(context, jpeg, jpeg)).toEqual(ok('new-1'));
    expect(context.manager.create).toHaveBeenCalledWith(
      PropertyComparison,
      expect.objectContaining({
        title: 'Cuisine',
        doneOn: null,
        beforeStorageKey: 'comparisons/1.jpg',
        afterStorageKey: 'comparisons/2.jpg',
      }),
    );
  });

  it.each([
    ['photo avant absente', undefined, jpeg, 'MISSING_IMAGE', 'before'],
    ['photo après absente', jpeg, undefined, 'MISSING_IMAGE', 'after'],
    ['PDF avant', pdf, jpeg, 'UNSUPPORTED_FILE_TYPE', 'before'],
    ['HTML après', jpeg, html, 'UNSUPPORTED_FILE_TYPE', 'after'],
  ])('refuse : %s', async (_label, before, after, code, side) => {
    const context = setup();
    expect(await add(context, before, after)).toEqual(err({ code, side }));
    expect(context.storage.save).not.toHaveBeenCalled();
  });

  it('refuse le bien d’un autre propriétaire avant d’écrire', async () => {
    const context = setup({ owned: false });
    expect(await add(context, jpeg, jpeg)).toEqual(
      err({ code: 'PROPERTY_NOT_FOUND' }),
    );
    expect(context.storage.save).not.toHaveBeenCalled();
  });

  it.each([
    [
      'limite atteinte',
      { existing: MAX_COMPARISONS_PER_PROPERTY },
      'TOO_MANY_COMPARISONS',
    ],
    ['bien supprimé entre-temps', { locked: false }, 'PROPERTY_NOT_FOUND'],
  ])('efface les deux photos : %s', async (_label, options, code) => {
    const context = setup(options);
    expect(await add(context, jpeg, jpeg)).toEqual(err({ code }));
    expect(context.storage.remove).toHaveBeenCalledTimes(2);
  });

  it('efface les deux photos si la base échoue', async () => {
    const context = setup({ saveError: new Error('base coupée') });
    await expect(add(context, jpeg, jpeg)).rejects.toThrow('base coupée');
    expect(context.storage.remove).toHaveBeenCalledTimes(2);
  });
});

describe('lecture et suppression des comparatifs', () => {
  const comparison = Object.assign(new PropertyComparison(), {
    id: 'cmp-1',
    propertyId: 'prop-1',
    beforeStorageKey: 'comparisons/1.jpg',
    beforeMimeType: 'image/jpeg',
    beforeSizeBytes: 10,
    afterStorageKey: 'comparisons/2.webp',
    afterMimeType: 'image/webp',
    afterSizeBytes: 20,
  });

  it('sert chaque côté avec un nom de fichier lisible', () => {
    expect(GetComparisonUseCase.image(comparison, 'before')).toEqual({
      storageKey: 'comparisons/1.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: 10,
      fileName: 'avant.jpg',
    });
    expect(GetComparisonUseCase.image(comparison, 'after')).toEqual({
      storageKey: 'comparisons/2.webp',
      mimeType: 'image/webp',
      sizeBytes: 20,
      fileName: 'apres.webp',
    });
  });

  it('supprime le comparatif et ses deux photos', async () => {
    const repository = {
      findOne: jest.fn().mockResolvedValue(comparison),
      delete: jest.fn().mockResolvedValue(undefined),
    };
    const comparisons = repository as unknown as Repository<PropertyComparison>;
    const { storage, fileStorage } = setup();
    const useCase = new DeleteComparisonUseCase(
      comparisons,
      new GetComparisonUseCase(comparisons),
      fileStorage,
    );

    expect(await useCase.execute('owner-1', 'prop-1', 'cmp-1')).toEqual(
      ok(undefined),
    );
    expect(storage.remove.mock.calls).toEqual([
      ['comparisons/1.jpg'],
      ['comparisons/2.webp'],
    ]);

    repository.findOne.mockResolvedValue(null);
    repository.delete.mockClear();
    expect(await useCase.execute('owner-2', 'prop-1', 'cmp-1')).toEqual(
      err({ code: 'COMPARISON_NOT_FOUND' }),
    );
    expect(repository.delete).not.toHaveBeenCalled();
  });

  it('regroupe les comparatifs par bien, sans requête inutile', async () => {
    const find = jest.fn().mockResolvedValue([comparison, comparison]);
    const reader = new PropertyComparisonsReader({
      find,
    } as unknown as Repository<PropertyComparison>);

    expect(await reader.byProperty([])).toEqual(new Map());
    expect(find).not.toHaveBeenCalled();
    expect((await reader.byProperty(['prop-1'])).get('prop-1')).toHaveLength(2);
  });
});
