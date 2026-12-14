import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ResetPasswordDto } from './email-actions.dto';

/** Messages d'erreur sur le mot de passe pour un corps de requête donné. */
async function passwordErrors(password: unknown): Promise<string[]> {
  const dto = plainToInstance(ResetPasswordDto, { token: 'jeton', password });
  const errors = await validate(dto);
  return errors
    .filter((error) => error.property === 'password')
    .flatMap((error) => Object.values(error.constraints ?? {}));
}

describe('ResetPasswordDto', () => {
  it('accepte un mot de passe conforme à la politique', async () => {
    expect(await passwordErrors('NouveauMotDePasse1!')).toEqual([]);
  });

  it.each([
    ['trop court', 'Court1!', '12 caractères'],
    ['sans chiffre', 'MotDePasseSansChiffre!', 'un chiffre'],
    ['sans lettre', '1234567890123!', 'une lettre'],
    ['sans symbole', 'MotDePasse12345', 'un symbole'],
  ])('refuse un mot de passe %s', async (_cas, password, attendu) => {
    const messages = await passwordErrors(password);
    expect(messages.some((message) => message.includes(attendu))).toBe(true);
  });

  it('refuse un mot de passe absent ou qui n’est pas une chaîne', async () => {
    expect(await passwordErrors(undefined)).not.toEqual([]);
    expect(await passwordErrors(123456789012)).not.toEqual([]);
  });
});
