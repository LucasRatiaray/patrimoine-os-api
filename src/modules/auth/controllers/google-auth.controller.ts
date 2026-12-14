import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Logger,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Throttle } from '@nestjs/throttler';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { CookieOptions, Request, Response } from 'express';
import type { Env } from '../../../core/config/env.config';
import { Public } from '../../../shared/decorators/public.decorator';
import {
  CompleteGoogleLoginDto,
  GoogleStartQueryDto,
} from '../dto/google-login.dto';
import type { LoginResponseDto } from '../dto/login-response.dto';
import { UserResponseDto } from '../dto/user-response.dto';
import {
  GoogleOAuthClient,
  newAuthorizationSecrets,
} from '../oauth/google-oauth.client';
import {
  CompleteGoogleLoginUseCase,
  GoogleSignInUseCase,
  type SignupRole,
} from '../use-cases/google-login.use-cases';
import {
  REFRESH_COOKIE_NAME,
  readUserAgent,
  refreshCookieOptions,
  wantsBodyTransport,
} from './refresh-cookie';
import { twoFactorLockedException } from './two-factor-locked';

const STATE_COOKIE = 'google_oauth';
const STATE_TTL_S = 10 * 60;
const STATE_PURPOSE = 'google_oauth_state';
const MS_PER_DAY = 24 * 60 * 60 * 1000;

type StatePayload = {
  purpose: string;
  state: string;
  nonce: string;
  codeVerifier: string;
  role: SignupRole | null;
};

/**
 * Connexion « Continuer avec Google » (OpenID Connect, code + PKCE).
 *
 * 1. `GET /auth/google` redirige vers Google ; `state`, `nonce` et le
 *    vérificateur PKCE sont gardés dans un cookie signé, httpOnly et court.
 * 2. `GET /auth/google/callback` vérifie le `state`, échange le code, vérifie
 *    le jeton d'identité, retrouve ou crée le compte, puis renvoie vers le
 *    front avec un ticket court dans le fragment d'URL (jamais envoyé aux
 *    serveurs ni journalisé).
 * 3. `POST /auth/google/complete` échange le ticket (et le code 2FA éventuel)
 *    contre la session, comme une connexion classique.
 */
@ApiTags('auth')
@Public()
@Controller('auth')
export class GoogleAuthController {
  private readonly logger = new Logger(GoogleAuthController.name);

  constructor(
    private readonly google: GoogleOAuthClient,
    private readonly jwt: JwtService,
    private readonly signIn: GoogleSignInUseCase,
    private readonly complete: CompleteGoogleLoginUseCase,
    private readonly config: ConfigService<Env, true>,
  ) {}

  @Get('providers')
  @ApiOperation({ summary: 'Fournisseurs de connexion disponibles' })
  @ApiResponse({ status: 200, schema: { example: { google: true } } })
  providers(): { google: boolean } {
    return { google: this.google.isEnabled() };
  }

  @Get('google')
  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  @ApiOperation({
    summary:
      'Démarrer la connexion Google (redirection). `role` crée le compte s’il n’existe pas.',
  })
  @ApiResponse({ status: 302, description: 'Redirection vers Google' })
  async start(
    @Query() query: GoogleStartQueryDto,
    @Res() response: Response,
  ): Promise<void> {
    if (!this.google.isEnabled()) {
      return this.backToFront(response, { error: 'NOT_CONFIGURED' });
    }

    const secrets = newAuthorizationSecrets();
    const payload: StatePayload = {
      purpose: STATE_PURPOSE,
      state: secrets.state,
      nonce: secrets.nonce,
      codeVerifier: secrets.codeVerifier,
      role: query.role ?? null,
    };
    response.cookie(
      STATE_COOKIE,
      await this.jwt.signAsync(payload, { expiresIn: STATE_TTL_S }),
      this.stateCookieOptions(STATE_TTL_S * 1000),
    );
    response.redirect(HttpStatus.FOUND, this.google.authorizationUrl(secrets));
  }

  @Get('google/callback')
  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  @ApiOperation({ summary: 'Retour de Google (redirection vers le front)' })
  @ApiResponse({ status: 302, description: 'Redirection vers le front' })
  async callback(
    @Query('code') code: string | undefined,
    @Query('state') state: string | undefined,
    @Query('error') providerError: string | undefined,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const saved = await this.readState(request);
    response.clearCookie(STATE_COOKIE, this.stateCookieOptions());

    if (providerError) {
      return this.backToFront(response, {
        error:
          providerError === 'access_denied' ? 'ACCESS_DENIED' : 'GOOGLE_ERROR',
      });
    }
    if (!saved || !state || saved.state !== state || !code) {
      return this.backToFront(response, { error: 'INVALID_STATE' });
    }

    let identity;
    try {
      identity = await this.google.identify(
        code,
        saved.codeVerifier,
        saved.nonce,
      );
    } catch (error) {
      this.logger.warn(`Google sign-in rejected: ${String(error)}`);
      return this.backToFront(response, { error: 'GOOGLE_ERROR' });
    }

    const result = await this.signIn.execute(identity, saved.role);
    if (!result.ok) {
      return this.backToFront(response, { error: result.error.code });
    }
    return this.backToFront(response, {
      ticket: result.value.ticket,
      ...(result.value.created ? { created: '1' } : {}),
    });
  }

  @Post('google/complete')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @ApiOperation({
    summary:
      'Échanger le ticket Google (et le code 2FA éventuel) contre la session',
  })
  @ApiResponse({ status: 200, description: 'Connexion réussie' })
  @ApiResponse({
    status: 400,
    description: 'Ticket invalide, expiré ou déjà utilisé',
  })
  @ApiResponse({ status: 401, description: 'Code 2FA requis ou invalide' })
  @ApiResponse({ status: 423, description: 'Trop de codes 2FA invalides' })
  async completeLogin(
    @Body() dto: CompleteGoogleLoginDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<LoginResponseDto> {
    const result = await this.complete.execute(
      dto.ticket,
      dto.twoFactorCode,
      readUserAgent(request),
    );

    if (result.ok) {
      const { tokens, user } = result.value;
      if (wantsBodyTransport(request)) {
        return { ...tokens, user: UserResponseDto.fromEntity(user) };
      }
      const ttlDays = this.config.get('REFRESH_TOKEN_TTL_DAYS', {
        infer: true,
      });
      response.cookie(
        REFRESH_COOKIE_NAME,
        tokens.refreshToken,
        refreshCookieOptions(this.isProduction(), ttlDays * MS_PER_DAY),
      );
      return {
        accessToken: tokens.accessToken,
        user: UserResponseDto.fromEntity(user),
      };
    }

    switch (result.error.code) {
      case 'INVALID_TICKET':
        throw new BadRequestException(
          'La connexion Google a expiré. Veuillez recommencer.',
        );
      case 'ACCOUNT_NOT_ACTIVE':
        throw new ForbiddenException("Ce compte n'est pas actif.");
      case 'TWO_FACTOR_REQUIRED':
        throw new HttpException(
          {
            code: 'TWO_FACTOR_REQUIRED',
            message: 'Code d’authentification à deux facteurs (TOTP) requis.',
          },
          HttpStatus.UNAUTHORIZED,
        );
      case 'INVALID_TWO_FACTOR_CODE':
        throw new HttpException(
          {
            code: 'INVALID_TWO_FACTOR_CODE',
            message: 'Code d’authentification invalide.',
          },
          HttpStatus.UNAUTHORIZED,
        );
      case 'TWO_FACTOR_LOCKED':
        throw twoFactorLockedException(result.error.until);
    }
  }

  // --- interne ---

  private isProduction(): boolean {
    return this.config.get('NODE_ENV', { infer: true }) === 'production';
  }

  /**
   * Le retour de Google est une navigation venant d'un autre site : le cookie
   * doit être `Lax` pour être envoyé (un cookie `Strict` ne le serait pas).
   */
  private stateCookieOptions(maxAge?: number): CookieOptions {
    return {
      httpOnly: true,
      secure: this.isProduction(),
      sameSite: 'lax',
      path: '/api/v1/auth/google',
      ...(maxAge ? { maxAge } : {}),
    };
  }

  private async readState(request: Request): Promise<StatePayload | null> {
    const cookies = request.cookies as Record<string, unknown> | undefined;
    const raw = cookies?.[STATE_COOKIE];
    if (typeof raw !== 'string') return null;
    try {
      const payload = await this.jwt.verifyAsync<StatePayload>(raw);
      return payload.purpose === STATE_PURPOSE ? payload : null;
    } catch {
      return null;
    }
  }

  private backToFront(
    response: Response,
    params: Record<string, string>,
  ): void {
    const target = new URL(
      '/oauth/callback',
      this.config.get('FRONTEND_URL', { infer: true }),
    );
    target.hash = new URLSearchParams(params).toString();
    response.redirect(HttpStatus.FOUND, target.toString());
  }
}
