import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreatePropertyDto } from './create-property.dto';
import { ListPropertiesQueryDto } from './list-properties-query.dto';

async function errorsOf<T extends object>(
  cls: new () => T,
  plain: object,
): Promise<string[]> {
  const errors = await validate(plainToInstance(cls, plain));
  return errors.map((e) => e.property);
}

describe('CreatePropertyDto', () => {
  const valid = {
    name: '  T3 Paris  ',
    address: '24 rue de la République, Paris',
    monthlyRent: 1250.5,
  };

  it('accepte un bien minimal et nettoie les espaces', async () => {
    const dto = plainToInstance(CreatePropertyDto, valid);

    expect(await validate(dto)).toHaveLength(0);
    expect(dto.name).toBe('T3 Paris');
  });

  it('refuse un loyer négatif ou à plus de deux décimales', async () => {
    expect(
      await errorsOf(CreatePropertyDto, { ...valid, monthlyRent: -1 }),
    ).toContain('monthlyRent');
    expect(
      await errorsOf(CreatePropertyDto, { ...valid, monthlyRent: 10.123 }),
    ).toContain('monthlyRent');
  });

  it('refuse les photos qui ne sont pas des URL (ex. data: base64)', async () => {
    expect(
      await errorsOf(CreatePropertyDto, {
        ...valid,
        photos: ['data:image/png;base64,AAAA'],
      }),
    ).toContain('photos');
  });

  it('refuse des coordonnées hors limites', async () => {
    expect(
      await errorsOf(CreatePropertyDto, {
        ...valid,
        coordinates: { lat: 120, lng: 2 },
      }),
    ).toContain('coordinates');
  });
});

describe('ListPropertiesQueryDto', () => {
  it('convertit les paramètres de query string et applique les défauts', async () => {
    const dto = plainToInstance(ListPropertiesQueryDto, { page: '2' });

    expect(await validate(dto)).toHaveLength(0);
    expect(dto).toMatchObject({
      page: 2,
      limit: 10,
      status: 'all',
      sortBy: 'addedDate',
      sortOrder: 'desc',
    });
  });

  it('plafonne la taille de page', async () => {
    expect(await errorsOf(ListPropertiesQueryDto, { limit: '500' })).toContain(
      'limit',
    );
  });

  it('refuse un champ de tri arbitraire', async () => {
    expect(
      await errorsOf(ListPropertiesQueryDto, { sortBy: 'owner_id' }),
    ).toContain('sortBy');
  });
});
