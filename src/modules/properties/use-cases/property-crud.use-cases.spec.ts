import { Repository } from 'typeorm';
import type { FileStorageService } from '../../../core/storage/file-storage.service';
import { Lease } from '../../leases/entities/lease.entity';
import { PropertyComparison } from '../entities/property-comparison.entity';
import { PropertyFile } from '../entities/property-file.entity';
import { Property, PropertyStatus } from '../entities/property.entity';
import { CreatePropertyUseCase } from './create-property.use-case';
import { DeletePropertyUseCase } from './delete-property.use-case';
import { GetPropertyUseCase } from './get-property.use-case';
import { UpdatePropertyUseCase } from './update-property.use-case';

type RepoMock = {
  create: jest.Mock;
  save: jest.Mock;
  findOne: jest.Mock;
  softDelete: jest.Mock;
};

function makeRepo(): RepoMock {
  return {
    create: jest.fn((fields: Partial<Property>) =>
      Object.assign(new Property(), fields),
    ),
    save: jest.fn((p: Property) => Promise.resolve(p)),
    findOne: jest.fn(),
    softDelete: jest.fn(),
  };
}

function existingProperty(): Property {
  return Object.assign(new Property(), {
    id: 'prop-1',
    ownerId: 'owner-1',
    name: 'T2 Lyon',
    address: '1 rue X, Lyon',
    status: PropertyStatus.Vacant,
    monthlyRent: 800,
    charges: 50,
    deposit: 800,
    dpe: 'D',
    description: '',
    imageUrl: null,
    photos: [],
    latitude: null,
    longitude: null,
  });
}

describe('CreatePropertyUseCase', () => {
  it('rattache le bien au propriétaire connecté et applique les défauts', async () => {
    const repo = makeRepo();
    const useCase = new CreatePropertyUseCase(
      repo as unknown as Repository<Property>,
    );

    const result = await useCase.execute('owner-1', {
      name: 'T3 Paris',
      address: '24 rue de la République, Paris',
      monthlyRent: 1250,
      photos: ['https://cdn.test/a.jpg', 'https://cdn.test/b.jpg'],
      coordinates: { lat: 48.85, lng: 2.35 },
    });

    expect(result.ok).toBe(true);
    const created = result.ok ? result.value : null;
    expect(created).toMatchObject({
      ownerId: 'owner-1',
      status: PropertyStatus.Vacant,
      charges: 0,
      deposit: 0,
      latitude: 48.85,
      longitude: 2.35,
      // Sans vignette explicite, la première photo sert de couverture.
      imageUrl: 'https://cdn.test/a.jpg',
    });
    expect(repo.save).toHaveBeenCalledWith(created);
  });

  it('refuse le statut « occupé » : il découle d’un bail', async () => {
    const repo = makeRepo();
    const useCase = new CreatePropertyUseCase(
      repo as unknown as Repository<Property>,
    );

    const result = await useCase.execute('owner-1', {
      name: 'T3 Paris',
      address: '24 rue de la République, Paris',
      monthlyRent: 1250,
      status: PropertyStatus.Occupied,
    });

    expect(result).toEqual({
      ok: false,
      error: { code: 'STATUS_MANAGED_BY_LEASE' },
    });
    expect(repo.save).not.toHaveBeenCalled();
  });
});

describe('GetPropertyUseCase', () => {
  it('ne cherche que parmi les biens du propriétaire', async () => {
    const repo = makeRepo();
    repo.findOne.mockResolvedValue(null);
    const useCase = new GetPropertyUseCase(
      repo as unknown as Repository<Property>,
    );

    const result = await useCase.execute('owner-2', 'prop-1');

    expect(repo.findOne).toHaveBeenCalledWith({
      where: { id: 'prop-1', ownerId: 'owner-2' },
    });
    expect(result).toEqual({
      ok: false,
      error: { code: 'PROPERTY_NOT_FOUND' },
    });
  });
});

describe('UpdatePropertyUseCase', () => {
  it('ne modifie que les champs fournis', async () => {
    const repo = makeRepo();
    repo.findOne.mockResolvedValue(existingProperty());
    const useCase = new UpdatePropertyUseCase(
      repo as unknown as Repository<Property>,
    );

    const result = await useCase.execute('owner-1', 'prop-1', {
      monthlyRent: 850,
      status: PropertyStatus.UnderWorks,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toMatchObject({
        monthlyRent: 850,
        status: PropertyStatus.UnderWorks,
        name: 'T2 Lyon',
        charges: 50,
      });
    }
  });

  it.each([
    ['libre -> occupé', PropertyStatus.Vacant, PropertyStatus.Occupied],
    ['occupé -> libre', PropertyStatus.Occupied, PropertyStatus.Vacant],
    ['occupé -> travaux', PropertyStatus.Occupied, PropertyStatus.UnderWorks],
  ])('refuse de changer le statut %s hors bail', async (_label, from, to) => {
    const repo = makeRepo();
    repo.findOne.mockResolvedValue(
      Object.assign(existingProperty(), { status: from }),
    );
    const useCase = new UpdatePropertyUseCase(
      repo as unknown as Repository<Property>,
    );

    const result = await useCase.execute('owner-1', 'prop-1', {
      status: to,
    });

    expect(result).toEqual({
      ok: false,
      error: { code: 'STATUS_MANAGED_BY_LEASE' },
    });
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('accepte un bien loué renvoyé avec son statut inchangé', async () => {
    const repo = makeRepo();
    repo.findOne.mockResolvedValue(
      Object.assign(existingProperty(), { status: PropertyStatus.Occupied }),
    );
    const useCase = new UpdatePropertyUseCase(
      repo as unknown as Repository<Property>,
    );

    const result = await useCase.execute('owner-1', 'prop-1', {
      status: PropertyStatus.Occupied,
      description: 'Studio rénové',
    });

    expect(result.ok).toBe(true);
    expect(repo.save).toHaveBeenCalled();
  });

  it('signale un bien introuvable sans rien enregistrer', async () => {
    const repo = makeRepo();
    repo.findOne.mockResolvedValue(null);
    const useCase = new UpdatePropertyUseCase(
      repo as unknown as Repository<Property>,
    );

    const result = await useCase.execute('owner-1', 'prop-x', {
      monthlyRent: 1,
    });

    expect(result.ok).toBe(false);
    expect(repo.save).not.toHaveBeenCalled();
  });
});

describe('DeletePropertyUseCase', () => {
  function setup(
    hasActiveLease: boolean,
    affected: number,
    storedKeys: string[] = [],
    comparisonKeys: [string, string][] = [],
  ) {
    const repo = makeRepo();
    repo.softDelete.mockResolvedValue({ affected });
    const leases = { exists: jest.fn().mockResolvedValue(hasActiveLease) };
    const files = {
      find: jest
        .fn()
        .mockResolvedValue(storedKeys.map((storageKey) => ({ storageKey }))),
      delete: jest.fn().mockResolvedValue({ affected: storedKeys.length }),
    };
    const comparisons = {
      find: jest
        .fn()
        .mockResolvedValue(
          comparisonKeys.map((keys) => ({ storageKeys: () => keys })),
        ),
      delete: jest.fn().mockResolvedValue({ affected: comparisonKeys.length }),
    };
    const storage = { remove: jest.fn().mockResolvedValue(undefined) };
    const useCase = new DeletePropertyUseCase(
      repo as unknown as Repository<Property>,
      leases as unknown as Repository<Lease>,
      files as unknown as Repository<PropertyFile>,
      comparisons as unknown as Repository<PropertyComparison>,
      storage as unknown as FileStorageService,
    );
    return { repo, leases, files, comparisons, storage, useCase };
  }

  it('supprime logiquement le bien du propriétaire', async () => {
    const { repo, useCase } = setup(false, 1);

    const result = await useCase.execute('owner-1', 'prop-1');

    expect(repo.softDelete).toHaveBeenCalledWith({
      id: 'prop-1',
      ownerId: 'owner-1',
    });
    expect(result.ok).toBe(true);
  });

  it('efface les photos et documents déposés sur le bien', async () => {
    const { files, storage, useCase } = setup(false, 1, [
      'properties/a.jpg',
      'properties/b.pdf',
    ]);

    const result = await useCase.execute('owner-1', 'prop-1');

    expect(result.ok).toBe(true);
    expect(files.delete).toHaveBeenCalledWith({ propertyId: 'prop-1' });
    expect(storage.remove).toHaveBeenCalledWith('properties/a.jpg');
    expect(storage.remove).toHaveBeenCalledWith('properties/b.pdf');
  });

  it('efface les comparatifs avant/après et leurs deux photos', async () => {
    const { comparisons, storage, useCase } = setup(
      false,
      1,
      [],
      [['comparisons/avant.jpg', 'comparisons/apres.jpg']],
    );

    const result = await useCase.execute('owner-1', 'prop-1');

    expect(result.ok).toBe(true);
    expect(comparisons.delete).toHaveBeenCalledWith({ propertyId: 'prop-1' });
    expect(storage.remove).toHaveBeenCalledWith('comparisons/avant.jpg');
    expect(storage.remove).toHaveBeenCalledWith('comparisons/apres.jpg');
  });

  it('signale un bien introuvable ou appartenant à un autre', async () => {
    const { files, storage, useCase } = setup(false, 0, ['properties/a.jpg']);

    const result = await useCase.execute('owner-2', 'prop-1');

    expect(result).toEqual({
      ok: false,
      error: { code: 'PROPERTY_NOT_FOUND' },
    });
    expect(files.delete).not.toHaveBeenCalled();
    expect(storage.remove).not.toHaveBeenCalled();
  });

  it('refuse de supprimer un bien qui a un bail en cours', async () => {
    const { repo, useCase } = setup(true, 1);

    const result = await useCase.execute('owner-1', 'prop-1');

    expect(result).toEqual({
      ok: false,
      error: { code: 'PROPERTY_HAS_ACTIVE_LEASE' },
    });
    expect(repo.softDelete).not.toHaveBeenCalled();
  });
});
