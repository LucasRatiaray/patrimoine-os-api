import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { IsCalendarDate } from './is-calendar-date.decorator';

class Sample {
  @IsCalendarDate()
  date!: string;
}

async function isValid(date: unknown): Promise<boolean> {
  const errors = await validate(plainToInstance(Sample, { date }));
  return errors.length === 0;
}

describe('IsCalendarDate', () => {
  it('accepte une date AAAA-MM-JJ existante', async () => {
    expect(await isValid('2026-01-15')).toBe(true);
    expect(await isValid('2028-02-29')).toBe(true);
  });

  it.each([
    ['date inexistante', '2026-02-30'],
    ['heure incluse', '2026-01-15T10:00:00Z'],
    ['format français', '15/01/2026'],
    ['pas une chaîne', 20260115],
  ])('refuse : %s', async (_label, value) => {
    expect(await isValid(value)).toBe(false);
  });
});
