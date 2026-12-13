import { validateEnv } from './env.config';

const baseEnv = {
  NODE_ENV: 'test',
  PORT: '3000',
  HOST: '0.0.0.0',
  LOG_LEVEL: 'info',
  CORS_ORIGIN: 'http://localhost:5173',
  DB_HOST: 'localhost',
  DB_PORT: '5432',
  DB_USER: 'postgres',
  DB_PASSWORD: 'postgres',
  DB_NAME: 'patrimoine_os',
  DB_LOGGING: 'false',
  JWT_ACCESS_SECRET: 'x'.repeat(32),
  JWT_ACCESS_TTL: '15m',
  REFRESH_TOKEN_TTL_DAYS: '7',
};

describe('validateEnv — CORS_ORIGIN', () => {
  it('accepte une seule origine, comme avant', () => {
    expect(validateEnv(baseEnv).CORS_ORIGIN).toEqual(['http://localhost:5173']);
  });

  it('accepte plusieurs origines séparées par des virgules (site web et aperçu mobile)', () => {
    const env = validateEnv({
      ...baseEnv,
      CORS_ORIGIN: 'http://localhost:5173, http://localhost:8081 ,',
    });

    expect(env.CORS_ORIGIN).toEqual([
      'http://localhost:5173',
      'http://localhost:8081',
    ]);
  });

  it('refuse une liste vide ou une origine qui n’est pas une URL', () => {
    expect(() => validateEnv({ ...baseEnv, CORS_ORIGIN: ' , ' })).toThrow(
      /CORS_ORIGIN/,
    );
    expect(() =>
      validateEnv({ ...baseEnv, CORS_ORIGIN: 'http://localhost:5173,*' }),
    ).toThrow(/CORS_ORIGIN/);
  });
});
