import type { ConfigService } from '@nestjs/config';
import { createHash, createSign, generateKeyPairSync } from 'node:crypto';
import type { Env } from '../../../core/config/env.config';
import {
  GoogleOAuthClient,
  newAuthorizationSecrets,
} from './google-oauth.client';

const env: Partial<Env> = {
  GOOGLE_CLIENT_ID: 'client-1',
  GOOGLE_CLIENT_SECRET: 'valeur-de-test',
  GOOGLE_REDIRECT_URI: 'https://api.example.com/api/v1/auth/google/callback',
  GOOGLE_AUTH_URL: 'https://google.example/auth',
  GOOGLE_TOKEN_URL: 'https://google.example/token',
  GOOGLE_JWKS_URL: 'https://google.example/certs',
  GOOGLE_ISSUER: 'https://accounts.google.com',
};
const clientWith = (values: Partial<Env>) => {
  const client = new GoogleOAuthClient({
    get: (key: keyof Env) => values[key],
  } as unknown as ConfigService<Env, true>);
  client['logger'].debug = jest.fn();
  return client;
};

const google = generateKeyPairSync('rsa', { modulusLength: 2048 });
const pirate = generateKeyPairSync('rsa', { modulusLength: 2048 });

const encode = (value: object) =>
  Buffer.from(JSON.stringify(value)).toString('base64url');

/** Jeton d'identité signé comme le ferait Google. */
function idToken(
  claims: object = {},
  { header = {}, key = google.privateKey } = {},
) {
  const content = [
    encode({ alg: 'RS256', kid: 'cle-1', ...header }),
    encode({
      iss: 'https://accounts.google.com',
      aud: 'client-1',
      exp: Math.floor(Date.now() / 1000) + 3600,
      nonce: 'nonce-1',
      sub: 'google-1',
      email: 'Ada@Example.com',
      email_verified: true,
      given_name: 'Ada',
      family_name: 'Lovelace',
      ...claims,
    }),
  ].join('.');
  const signature = createSign('RSA-SHA256').update(content).sign(key);
  return `${content}.${signature.toString('base64url')}`;
}

describe('GoogleOAuthClient', () => {
  let client: GoogleOAuthClient;
  let fetchMock: jest.SpyInstance;
  const json = (body: unknown, status = 200) =>
    Promise.resolve(new Response(JSON.stringify(body), { status }));
  const keys = () => ({
    keys: [
      {
        ...google.publicKey.export({ format: 'jwk' }),
        kid: 'cle-1',
        alg: 'RS256',
      },
    ],
  });

  beforeEach(() => {
    client = clientWith(env);
    fetchMock = jest
      .spyOn(global, 'fetch')
      .mockImplementation(() => json(keys()));
  });

  afterEach(() => jest.restoreAllMocks());

  it('n’est actif que si la configuration est complète', () => {
    expect(client.isEnabled()).toBe(true);
    expect(
      clientWith({ ...env, GOOGLE_CLIENT_SECRET: undefined }).isEnabled(),
    ).toBe(false);
  });

  it('prépare une demande d’autorisation avec PKCE', () => {
    const secrets = newAuthorizationSecrets();
    expect(secrets.codeChallenge).toBe(
      createHash('sha256').update(secrets.codeVerifier).digest('base64url'),
    );

    const url = new URL(client.authorizationUrl(secrets));
    expect(url.origin + url.pathname).toBe('https://google.example/auth');
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      client_id: 'client-1',
      response_type: 'code',
      state: secrets.state,
      nonce: secrets.nonce,
      code_challenge: secrets.codeChallenge,
      code_challenge_method: 'S256',
    });
    // Le vérificateur reste secret jusqu'à l'échange du code.
    expect(url.toString()).not.toContain(secrets.codeVerifier);
  });

  describe('verifyIdToken', () => {
    it('lit l’identité d’un jeton valide', async () => {
      expect(await client.verifyIdToken(idToken(), 'nonce-1')).toEqual({
        sub: 'google-1',
        email: 'ada@example.com',
        emailVerified: true,
        givenName: 'Ada',
        familyName: 'Lovelace',
      });
    });

    it('déduit prénom et nom du nom complet s’ils manquent', async () => {
      const token = idToken({
        given_name: undefined,
        family_name: undefined,
        name: 'Ada King Lovelace',
        email_verified: 'false',
      });
      expect(await client.verifyIdToken(token, 'nonce-1')).toMatchObject({
        givenName: 'Ada',
        familyName: 'King Lovelace',
        emailVerified: false,
      });
    });

    it.each([
      ['mal formé', () => 'a.b', 'Malformed'],
      [
        'sans signature (alg none)',
        () => idToken({}, { header: { alg: 'none' } }),
        'algorithm',
      ],
      [
        'signé par quelqu’un d’autre',
        () => idToken({}, { key: pirate.privateKey }),
        'signature',
      ],
      [
        'signé par une clé inconnue',
        () => idToken({}, { header: { kid: 'cle-9' } }),
        'Unknown signing key',
      ],
      [
        'émis par un autre service',
        () => idToken({ iss: 'https://pirate.example' }),
        'issuer',
      ],
      [
        'destiné à une autre application',
        () => idToken({ aud: 'autre-client' }),
        'audience',
      ],
      ['expiré', () => idToken({ exp: 1 }), 'Expired'],
      ['rejoué avec un autre nonce', () => idToken({ nonce: 'x' }), 'Nonce'],
      ['sans adresse e-mail', () => idToken({ email: undefined }), 'identity'],
    ])('refuse un jeton %s', async (_label, token, message) => {
      await expect(client.verifyIdToken(token(), 'nonce-1')).rejects.toThrow(
        message,
      );
    });

    it('garde les clés de Google en mémoire', async () => {
      await client.verifyIdToken(idToken(), 'nonce-1');
      await client.verifyIdToken(idToken(), 'nonce-1');
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('échoue si les clés de Google sont inaccessibles', async () => {
      fetchMock.mockImplementation(() => json({}, 503));
      await expect(client.verifyIdToken(idToken(), 'nonce-1')).rejects.toThrow(
        'JWKS answered 503',
      );
    });
  });

  describe('identify', () => {
    it('échange le code avec le vérificateur PKCE', async () => {
      fetchMock.mockImplementation((url: string) =>
        json(url.endsWith('/token') ? { id_token: idToken() } : keys()),
      );
      expect(
        await client.identify('code-1', 'verificateur', 'nonce-1'),
      ).toMatchObject({ sub: 'google-1' });

      const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(url).toBe('https://google.example/token');
      expect(Object.fromEntries(init.body as URLSearchParams)).toMatchObject({
        grant_type: 'authorization_code',
        code: 'code-1',
        code_verifier: 'verificateur',
      });
    });

    it.each([
      ['code refusé', {}, 400, 'Token endpoint answered 400'],
      ['réponse sans jeton', {}, 200, 'No id_token'],
    ])('échoue : %s', async (_label, body, status, message) => {
      fetchMock.mockImplementation(() => json(body, status));
      await expect(client.identify('code', 'v', 'n')).rejects.toThrow(message);
    });
  });
});
