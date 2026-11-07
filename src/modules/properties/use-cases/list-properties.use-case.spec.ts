import { FindOperator, Repository } from 'typeorm';
import { ListPropertiesQueryDto } from '../dto/list-properties-query.dto';
import { Property, PropertyStatus } from '../entities/property.entity';
import {
  escapeLikePattern,
  ListPropertiesUseCase,
} from './list-properties.use-case';

type FindAndCountArgs = {
  where: Array<Record<string, unknown>>;
  order: Record<string, string>;
  skip: number;
  take: number;
};

function query(
  overrides: Partial<ListPropertiesQueryDto> = {},
): ListPropertiesQueryDto {
  return Object.assign(new ListPropertiesQueryDto(), overrides);
}

describe('ListPropertiesUseCase', () => {
  let findAndCount: jest.Mock<
    Promise<[Property[], number]>,
    [FindAndCountArgs]
  >;
  let useCase: ListPropertiesUseCase;

  beforeEach(() => {
    findAndCount = jest
      .fn<Promise<[Property[], number]>, [FindAndCountArgs]>()
      .mockResolvedValue([[], 0]);
    useCase = new ListPropertiesUseCase({
      findAndCount,
    } as unknown as Repository<Property>);
  });

  const lastCall = (): FindAndCountArgs => findAndCount.mock.calls[0][0];

  it('limite toujours la recherche aux biens du propriétaire connecté', async () => {
    await useCase.execute('owner-1', query({ search: 'paris' }));

    for (const clause of lastCall().where) {
      expect(clause.ownerId).toBe('owner-1');
    }
  });

  it('applique par défaut tri par date décroissante et première page', async () => {
    await useCase.execute('owner-1', query());

    expect(lastCall().order).toEqual({ createdAt: 'DESC', id: 'ASC' });
    expect(lastCall().skip).toBe(0);
    expect(lastCall().take).toBe(10);
    expect(lastCall().where).toEqual([{ ownerId: 'owner-1' }]);
  });

  it('filtre par statut, trie par loyer et calcule le décalage de page', async () => {
    await useCase.execute(
      'owner-1',
      query({
        status: PropertyStatus.Occupied,
        sortBy: 'monthlyRent',
        sortOrder: 'asc',
        page: 3,
        limit: 5,
      }),
    );

    expect(lastCall().where).toEqual([
      { ownerId: 'owner-1', status: PropertyStatus.Occupied },
    ]);
    expect(lastCall().order).toEqual({ monthlyRent: 'ASC', id: 'ASC' });
    expect(lastCall().skip).toBe(10);
    expect(lastCall().take).toBe(5);
  });

  it('cherche sur le nom OU l’adresse', async () => {
    await useCase.execute('owner-1', query({ search: 'lyon' }));

    const [byName, byAddress] = lastCall().where;
    expect((byName.name as FindOperator<string>).value).toBe('%lyon%');
    expect((byAddress.address as FindOperator<string>).value).toBe('%lyon%');
  });

  it('renvoie le nombre total de pages', async () => {
    findAndCount.mockResolvedValue([[], 11]);

    const page = await useCase.execute('owner-1', query({ limit: 5 }));

    expect(page).toMatchObject({ total: 11, page: 1, limit: 5, totalPages: 3 });
  });
});

describe('escapeLikePattern', () => {
  it('neutralise les jokers SQL saisis par l’utilisateur', () => {
    expect(escapeLikePattern('100%_\\')).toBe('100\\%\\_\\\\');
  });
});
