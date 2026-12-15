import {
  type ArgumentsHost,
  BadRequestException,
  HttpException,
  NotFoundException,
} from '@nestjs/common';
import * as Sentry from '@sentry/node';
import { AllExceptionsFilter } from './all-exceptions.filter';

jest.mock('@sentry/node', () => ({ captureException: jest.fn() }));

describe('AllExceptionsFilter', () => {
  const filter = new AllExceptionsFilter();
  const logged = jest.fn();
  filter['logger'].error = logged;

  function handle(exception: unknown) {
    const json = jest.fn();
    const status = jest.fn(() => ({ json }));
    filter.catch(exception, {
      switchToHttp: () => ({
        getResponse: () => ({ status }),
        getRequest: () => ({
          method: 'GET',
          url: '/api/v1/verify?token=secret',
          path: '/api/v1/verify',
        }),
      }),
    } as unknown as ArgumentsHost);
    const [[body]] = json.mock.calls as [[Record<string, unknown>]];
    return { status, body };
  }

  beforeEach(() => jest.clearAllMocks());

  it('garde le statut, le message et le code d’une erreur prévue', () => {
    const { status, body } = handle(
      new HttpException(
        { code: 'TWO_FACTOR_REQUIRED', message: 'Code requis' },
        401,
      ),
    );
    expect(status).toHaveBeenCalledWith(401);
    expect(body).toMatchObject({
      success: false,
      code: 'TWO_FACTOR_REQUIRED',
      message: 'Code requis',
      errorId: undefined,
    });
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it.each([
    [new NotFoundException('Bien introuvable.'), 'Bien introuvable.'],
    [new BadRequestException(['a', 'b']), ['a', 'b']],
    [new HttpException('Texte simple', 409), 'Texte simple'],
  ])('transmet le message de %s', (exception, message) => {
    expect(handle(exception).body.message).toEqual(message);
  });

  it('cache le détail d’une erreur imprévue et la signale', () => {
    const { status, body } = handle(new Error('mot de passe de la base'));
    expect(status).toHaveBeenCalledWith(500);
    expect(body.message).toBe('Une erreur interne est survenue.');
    expect(JSON.stringify(body)).not.toContain('mot de passe de la base');

    // Le même identifiant relie la réponse, le journal et Sentry.
    expect(body.errorId).toMatch(/^err_[0-9a-f]{8}$/);
    expect(logged).toHaveBeenCalledWith(
      expect.stringContaining(body.errorId as string),
    );
    // L'URL est envoyée à Sentry sans ses paramètres, qui portent des jetons.
    expect(Sentry.captureException).toHaveBeenCalledWith(expect.any(Error), {
      tags: { errorId: body.errorId, method: 'GET' },
      extra: { path: '/api/v1/verify' },
    });
  });

  it('accepte une valeur levée qui n’est pas une erreur', () => {
    expect(handle('panne').status).toHaveBeenCalledWith(500);
  });
});
