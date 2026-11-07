import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  createHash,
  createPublicKey,
  randomBytes,
  verify as verifySignature,
  type JsonWebKey,
  type KeyObject,
} from 'node:crypto';
import type { Env } from '../../../core/config/env.config';

/** Ce qu'on retient du jeton d'identité Google (OpenID Connect). */
export type GoogleIdentity = {
  sub: string;
  email: string;
  emailVerified: boolean;
  givenName: string;
  familyName: string;
};

type IdTokenClaims = {
  iss?: string;
  aud?: string | string[];
  exp?: number;
  iat?: number;
  nonce?: string;
  sub?: string;
  email?: string;
  email_verified?: boolean | string;
  given_name?: string;
  family_name?: string;
  name?: string;
};

type Jwk = JsonWebKey & { kid?: string; kty?: string; alg?: string };

const JWKS_TTL_MS = 60 * 60 * 1000;
const CLOCK_SKEW_S = 60;

const base64url = (buffer: Buffer) => buffer.toString('base64url');

/** Paramètres de sécurité d'une tentative de connexion (gardés côté client dans un cookie signé). */
export function newAuthorizationSecrets() {
  const codeVerifier = base64url(randomBytes(32));
  return {
    state: base64url(randomBytes(24)),
    nonce: base64url(randomBytes(24)),
    codeVerifier,
    codeChallenge: base64url(
      createHash('sha256').update(codeVerifier).digest(),
    ),
  };
}

/**
 * Client OpenID Connect Google : URL d'autorisation (code + PKCE), échange du
 * code et vérification du jeton d'identité (signature RS256 avec les clés
 * publiques de Google, émetteur, audience, expiration, nonce). Les URL sont
 * configurables pour pouvoir tester contre un fournisseur local.
 */
@Injectable()
export class GoogleOAuthClient {
  private readonly logger = new Logger(GoogleOAuthClient.name);
  private keys: { fetchedAt: number; byKid: Map<string, KeyObject> } | null =
    null;

  constructor(private readonly config: ConfigService<Env, true>) {}

  isEnabled(): boolean {
    return Boolean(
      this.config.get('GOOGLE_CLIENT_ID', { infer: true }) &&
      this.config.get('GOOGLE_CLIENT_SECRET', { infer: true }) &&
      this.config.get('GOOGLE_REDIRECT_URI', { infer: true }),
    );
  }

  authorizationUrl(params: {
    state: string;
    nonce: string;
    codeChallenge: string;
  }): string {
    const url = new URL(this.config.get('GOOGLE_AUTH_URL', { infer: true }));
    url.search = new URLSearchParams({
      client_id: this.config.get('GOOGLE_CLIENT_ID', { infer: true }) ?? '',
      redirect_uri:
        this.config.get('GOOGLE_REDIRECT_URI', { infer: true }) ?? '',
      response_type: 'code',
      scope: 'openid email profile',
      state: params.state,
      nonce: params.nonce,
      code_challenge: params.codeChallenge,
      code_challenge_method: 'S256',
      prompt: 'select_account',
    }).toString();
    return url.toString();
  }

  /** Échange le code contre un jeton d'identité, puis le vérifie. */
  async identify(
    code: string,
    codeVerifier: string,
    nonce: string,
  ): Promise<GoogleIdentity> {
    const response = await fetch(
      this.config.get('GOOGLE_TOKEN_URL', { infer: true }),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          code_verifier: codeVerifier,
          client_id: this.config.get('GOOGLE_CLIENT_ID', { infer: true }) ?? '',
          client_secret:
            this.config.get('GOOGLE_CLIENT_SECRET', { infer: true }) ?? '',
          redirect_uri:
            this.config.get('GOOGLE_REDIRECT_URI', { infer: true }) ?? '',
        }),
        signal: AbortSignal.timeout(10_000),
      },
    );
    if (!response.ok) {
      throw new Error(`Token endpoint answered ${response.status}`);
    }
    const body = (await response.json()) as { id_token?: unknown };
    if (typeof body.id_token !== 'string') {
      throw new Error('No id_token in token response');
    }
    return this.verifyIdToken(body.id_token, nonce);
  }

  async verifyIdToken(idToken: string, nonce: string): Promise<GoogleIdentity> {
    const parts = idToken.split('.');
    if (parts.length !== 3) throw new Error('Malformed id_token');
    const [encodedHeader, encodedPayload, encodedSignature] = parts;

    const header = JSON.parse(
      Buffer.from(encodedHeader, 'base64url').toString('utf8'),
    ) as { alg?: string; kid?: string };
    if (header.alg !== 'RS256' || !header.kid) {
      throw new Error('Unexpected id_token algorithm');
    }

    const key = await this.publicKey(header.kid);
    const valid = verifySignature(
      'RSA-SHA256',
      Buffer.from(`${encodedHeader}.${encodedPayload}`),
      key,
      Buffer.from(encodedSignature, 'base64url'),
    );
    if (!valid) throw new Error('Invalid id_token signature');

    const claims = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf8'),
    ) as IdTokenClaims;
    const now = Math.floor(Date.now() / 1000);
    const issuers = [
      this.config.get('GOOGLE_ISSUER', { infer: true }),
      // Google émet indifféremment avec ou sans schéma.
      'accounts.google.com',
    ];
    const clientId = this.config.get('GOOGLE_CLIENT_ID', { infer: true });
    const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];

    if (!claims.iss || !issuers.includes(claims.iss)) {
      throw new Error('Unexpected issuer');
    }
    if (!clientId || !audiences.includes(clientId)) {
      throw new Error('Unexpected audience');
    }
    if (!claims.exp || claims.exp + CLOCK_SKEW_S < now) {
      throw new Error('Expired id_token');
    }
    if (claims.nonce !== nonce) throw new Error('Nonce mismatch');
    if (!claims.sub || !claims.email) throw new Error('Missing identity');

    const [first, ...rest] = (claims.name ?? '').split(' ');
    return {
      sub: claims.sub,
      email: claims.email.toLowerCase(),
      emailVerified:
        claims.email_verified === true || claims.email_verified === 'true',
      givenName: claims.given_name ?? first ?? '',
      familyName: claims.family_name ?? rest.join(' '),
    };
  }

  /** Clés publiques de Google, mises en cache ; rechargées pour un `kid` inconnu. */
  private async publicKey(kid: string): Promise<KeyObject> {
    const fresh =
      this.keys !== null && Date.now() - this.keys.fetchedAt < JWKS_TTL_MS;
    if (!fresh || !this.keys?.byKid.has(kid)) {
      await this.loadKeys();
    }
    const key = this.keys?.byKid.get(kid);
    if (!key) throw new Error('Unknown signing key');
    return key;
  }

  private async loadKeys(): Promise<void> {
    const response = await fetch(
      this.config.get('GOOGLE_JWKS_URL', { infer: true }),
      { signal: AbortSignal.timeout(10_000) },
    );
    if (!response.ok) throw new Error(`JWKS answered ${response.status}`);
    const { keys } = (await response.json()) as { keys?: Jwk[] };
    const byKid = new Map<string, KeyObject>();
    for (const jwk of keys ?? []) {
      if (jwk.kty === 'RSA' && jwk.kid) {
        byKid.set(jwk.kid, createPublicKey({ key: jwk, format: 'jwk' }));
      }
    }
    this.keys = { fetchedAt: Date.now(), byKid };
    this.logger.debug(`Loaded ${byKid.size} Google signing key(s)`);
  }
}
