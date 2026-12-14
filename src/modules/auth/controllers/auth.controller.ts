import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Env } from '../../../core/config/env.config';
import {
  REFRESH_COOKIE_NAME,
  clearRefreshCookieOptions,
  readRefreshToken,
  readUserAgent,
  refreshCookieOptions,
  wantsBodyTransport,
} from './refresh-cookie';
import { twoFactorLockedException } from './two-factor-locked';
import { Public } from '../../../shared/decorators/public.decorator';
import { CurrentUser } from '../decorators/current-user.decorator';
import { LoginDto } from '../dto/login.dto';
import { RefreshDto } from '../dto/refresh.dto';
import { LoginResponseDto } from '../dto/login-response.dto';
import { SignupDto } from '../dto/signup.dto';
import { UserResponseDto } from '../dto/user-response.dto';
import type { AuthenticatedUser } from '../types/authenticated-user';
import { GetMeUseCase } from '../use-cases/get-me.use-case';
import type { TokenPair } from '../services/token.service';
import { LoginUseCase } from '../use-cases/login.use-case';
import { RefreshUseCase } from '../use-cases/refresh.use-case';
import { SignupUseCase } from '../use-cases/signup.use-case';
import { LogoutUseCase } from '../use-cases/logout.use-case';
import {
  VerifyEmailDto,
  ResendVerificationDto,
  ForgotPasswordDto,
  ResetPasswordDto,
} from '../dto/email-actions.dto';
import {
  VerifyTwoFactorDto,
  TwoFactorSetupResponseDto,
} from '../dto/two-factor.dto';
import { VerifyEmailUseCase } from '../use-cases/verify-email.use-case';
import { ForgotPasswordUseCase } from '../use-cases/forgot-password.use-case';
import { ResetPasswordUseCase } from '../use-cases/reset-password.use-case';
import { ResendVerificationUseCase } from '../use-cases/resend-verification.use-case';
import {
  SetupTwoFactorUseCase,
  EnableTwoFactorUseCase,
  DisableTwoFactorUseCase,
} from '../use-cases/two-factor.use-cases';
import { ConfirmAccountDeletionDto, DeleteAccountDto } from '../dto/rgpd.dto';
import {
  ExportUserDataUseCase,
  type UserDataExport,
} from '../use-cases/export-user-data.use-case';
import {
  ConfirmAccountDeletionUseCase,
  DeleteAccountUseCase,
  RequestAccountDeletionUseCase,
} from '../use-cases/delete-account.use-case';
import { RequestMagicLinkDto, VerifyMagicLinkDto } from '../dto/magic-link.dto';
import { RequestMagicLinkUseCase } from '../use-cases/request-magic-link.use-case';
import { VerifyMagicLinkUseCase } from '../use-cases/verify-magic-link.use-case';

const ONE_MINUTE = 60_000;
const ONE_HOUR = 60 * ONE_MINUTE;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly signupUseCase: SignupUseCase,
    private readonly loginUseCase: LoginUseCase,
    private readonly refreshUseCase: RefreshUseCase,
    private readonly logoutUseCase: LogoutUseCase,
    private readonly getMeUseCase: GetMeUseCase,
    private readonly verifyEmailUseCase: VerifyEmailUseCase,
    private readonly forgotPasswordUseCase: ForgotPasswordUseCase,
    private readonly resetPasswordUseCase: ResetPasswordUseCase,
    private readonly resendVerificationUseCase: ResendVerificationUseCase,
    private readonly setupTwoFactorUseCase: SetupTwoFactorUseCase,
    private readonly enableTwoFactorUseCase: EnableTwoFactorUseCase,
    private readonly disableTwoFactorUseCase: DisableTwoFactorUseCase,
    private readonly exportUserDataUseCase: ExportUserDataUseCase,
    private readonly deleteAccountUseCase: DeleteAccountUseCase,
    private readonly requestAccountDeletionUseCase: RequestAccountDeletionUseCase,
    private readonly confirmAccountDeletionUseCase: ConfirmAccountDeletionUseCase,
    private readonly requestMagicLinkUseCase: RequestMagicLinkUseCase,
    private readonly verifyMagicLinkUseCase: VerifyMagicLinkUseCase,
    private readonly config: ConfigService<Env, true>,
  ) {}

  private isProduction(): boolean {
    return this.config.get('NODE_ENV', { infer: true }) === 'production';
  }

  private sendTokenPair(
    pair: TokenPair,
    request: Request,
    response: Response,
  ): LoginResponseDto {
    if (wantsBodyTransport(request)) {
      return pair;
    }

    const ttlDays = this.config.get('REFRESH_TOKEN_TTL_DAYS', { infer: true });

    response.cookie(
      REFRESH_COOKIE_NAME,
      pair.refreshToken,
      refreshCookieOptions(this.isProduction(), ttlDays * MS_PER_DAY),
    );

    return { accessToken: pair.accessToken };
  }

  @Public()
  @Post('signup')
  @Throttle({ default: { ttl: ONE_HOUR, limit: 5 } })
  @ApiOperation({ summary: 'Créer un compte propriétaire ou locataire' })
  @ApiResponse({ status: 201, type: UserResponseDto })
  @ApiResponse({ status: 409, description: 'Email déjà utilisé' })
  async signup(@Body() dto: SignupDto): Promise<UserResponseDto> {
    const result = await this.signupUseCase.execute(dto);

    if (!result.ok) {
      throw new ConflictException('Cet email est déjà utilisé.');
    }

    return UserResponseDto.fromEntity(result.value);
  }

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { ttl: ONE_MINUTE, limit: 5 } })
  @ApiOperation({ summary: 'Se connecter et obtenir un token d’accès' })
  @ApiResponse({ status: 200, type: LoginResponseDto })
  @ApiResponse({ status: 401, description: 'Identifiants invalides' })
  @ApiResponse({ status: 403, description: 'Compte suspendu ou bloqué' })
  @ApiResponse({ status: 423, description: 'Compte temporairement verrouillé' })
  async login(
    @Body() dto: LoginDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<LoginResponseDto> {
    const result = await this.loginUseCase.execute(dto, readUserAgent(request));

    if (result.ok) {
      return this.sendTokenPair(result.value, request, response);
    }

    const { error } = result;

    switch (error.code) {
      case 'INVALID_CREDENTIALS':
        throw new UnauthorizedException('Identifiants invalides.');
      case 'ACCOUNT_LOCKED':
        throw new HttpException(
          `Compte verrouillé jusqu'à ${error.until.toISOString()}.`,
          HttpStatus.LOCKED,
        );
      case 'ACCOUNT_NOT_ACTIVE':
        throw new ForbiddenException("Ce compte n'est pas actif.");
      case 'EMAIL_NOT_VERIFIED':
        throw new ForbiddenException(
          'Veuillez confirmer votre adresse e-mail avant de vous connecter.',
        );
      case 'PASSWORD_EXPIRED':
        throw new ForbiddenException(
          'Votre mot de passe a expiré (plus de 60 jours - règle de sécurité CNIL). Veuillez le réinitialiser.',
        );
      case 'TWO_FACTOR_REQUIRED':
        throw new HttpException(
          {
            code: 'TWO_FACTOR_REQUIRED',
            message: 'Code d’authentification à deux facteurs (TOTP) requis.',
          },
          HttpStatus.UNAUTHORIZED,
        );
      case 'INVALID_TWO_FACTOR_CODE':
        throw new UnauthorizedException(
          'Code d’authentification à deux facteurs invalide ou expiré.',
        );
      case 'TWO_FACTOR_LOCKED':
        throw twoFactorLockedException(error.until);
      default: {
        const exhaustive: never = error;
        throw new Error(`Cas de login non traité : ${String(exhaustive)}`);
      }
    }
  }

  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { ttl: ONE_MINUTE, limit: 10 } })
  @ApiOperation({ summary: 'Renouveler la paire de tokens' })
  @ApiResponse({ status: 200, type: LoginResponseDto })
  @ApiResponse({ status: 401, description: 'Refresh token invalide ou rejoué' })
  @ApiResponse({ status: 403, description: 'Compte suspendu ou bloqué' })
  async refresh(
    @Body() dto: RefreshDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<LoginResponseDto> {
    const presented = readRefreshToken(request, dto.refreshToken);

    if (presented === null) {
      throw new UnauthorizedException('Session expirée, reconnectez-vous.');
    }

    const result = await this.refreshUseCase.execute(
      presented,
      readUserAgent(request),
    );

    if (result.ok) {
      return this.sendTokenPair(result.value, request, response);
    }

    response.clearCookie(
      REFRESH_COOKIE_NAME,
      clearRefreshCookieOptions(this.isProduction()),
    );

    const { error } = result;

    switch (error.code) {
      // Un rejeu détecté répond exactement comme un token inconnu : signaler
      // la détection renseignerait l'attaquant sur l'état de son vol.
      case 'INVALID_REFRESH_TOKEN':
      case 'TOKEN_REUSED':
        throw new UnauthorizedException('Session expirée, reconnectez-vous.');
      case 'ACCOUNT_NOT_ACTIVE':
        throw new ForbiddenException("Ce compte n'est pas actif.");
      default: {
        const exhaustive: never = error;
        throw new Error(`Cas de refresh non traité : ${String(exhaustive)}`);
      }
    }
  }

  @Public()
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Révoquer la session courante' })
  @ApiResponse({ status: 204, description: 'Session révoquée' })
  async logout(
    @Body() dto: RefreshDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    const presented = readRefreshToken(request, dto.refreshToken);

    if (presented !== null) {
      await this.logoutUseCase.execute(presented);
    }

    response.clearCookie(
      REFRESH_COOKIE_NAME,
      clearRefreshCookieOptions(this.isProduction()),
    );
  }

  @Get('me')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Profil de l’utilisateur connecté' })
  @ApiResponse({ status: 200, type: UserResponseDto })
  @ApiResponse({ status: 401, description: 'Non authentifié' })
  async me(
    @CurrentUser() current: AuthenticatedUser,
  ): Promise<UserResponseDto> {
    const result = await this.getMeUseCase.execute(current.id);

    if (!result.ok) {
      throw new UnauthorizedException('Authentification requise.');
    }

    return UserResponseDto.fromEntity(result.value);
  }

  @Public()
  @Post('verify-email')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Valider une adresse e-mail via son token' })
  @ApiResponse({ status: 200, type: UserResponseDto })
  @ApiResponse({ status: 400, description: 'Token invalide ou expiré' })
  async verifyEmail(@Body() dto: VerifyEmailDto): Promise<UserResponseDto> {
    const result = await this.verifyEmailUseCase.execute(dto.token);
    if (!result.ok) {
      throw new BadRequestException(
        'Le lien de vérification est invalide ou a expiré.',
      );
    }
    return UserResponseDto.fromEntity(result.value);
  }

  @Public()
  @Post('resend-verification')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { ttl: ONE_MINUTE, limit: 3 } })
  @ApiOperation({ summary: 'Renvoyer un e-mail de confirmation' })
  async resendVerification(
    @Body() dto: ResendVerificationDto,
  ): Promise<{ message: string }> {
    await this.resendVerificationUseCase.execute(dto.email);
    return {
      message: 'Si un compte non vérifié existe, un e-mail a été envoyé.',
    };
  }

  @Public()
  @Post('forgot-password')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { ttl: ONE_MINUTE, limit: 3 } })
  @ApiOperation({
    summary: 'Demander un e-mail de réinitialisation de mot de passe',
  })
  async forgotPassword(
    @Body() dto: ForgotPasswordDto,
  ): Promise<{ message: string }> {
    await this.forgotPasswordUseCase.execute(dto.email);
    return {
      message:
        'Si le compte existe, un e-mail de réinitialisation a été envoyé.',
    };
  }

  @Public()
  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { ttl: ONE_MINUTE, limit: 5 } })
  @ApiOperation({ summary: 'Réinitialiser le mot de passe avec un token' })
  @ApiResponse({ status: 200, description: 'Mot de passe réinitialisé' })
  @ApiResponse({
    status: 400,
    description:
      'Token invalide ou expiré, mot de passe trop faible ou identique à l’ancien',
  })
  async resetPassword(
    @Body() dto: ResetPasswordDto,
  ): Promise<{ message: string }> {
    const result = await this.resetPasswordUseCase.execute(
      dto.token,
      dto.password,
    );
    if (!result.ok) {
      if (result.error.code === 'SAME_PASSWORD') {
        throw new BadRequestException(
          'Le nouveau mot de passe doit être différent de l’ancien.',
        );
      }
      throw new BadRequestException(
        'Le lien de réinitialisation est invalide ou a expiré.',
      );
    }
    return { message: 'Votre mot de passe a été mis à jour avec succès.' };
  }

  @Get('2fa/setup')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Générer une clé secrète et un QR Code TOTP' })
  @ApiResponse({ status: 200, type: TwoFactorSetupResponseDto })
  async setupTwoFactor(
    @CurrentUser() current: AuthenticatedUser,
  ): Promise<TwoFactorSetupResponseDto> {
    const result = await this.setupTwoFactorUseCase.execute(current.id);
    if (!result.ok) {
      throw new UnauthorizedException('Utilisateur introuvable.');
    }
    return result.value;
  }

  @Post('2fa/enable')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Valider et activer la double authentification' })
  @ApiResponse({ status: 200, description: '2FA activée' })
  async enableTwoFactor(
    @CurrentUser() current: AuthenticatedUser,
    @Body() dto: VerifyTwoFactorDto,
  ): Promise<{ message: string }> {
    const result = await this.enableTwoFactorUseCase.execute(
      current.id,
      dto.code,
    );
    if (!result.ok) {
      throw new BadRequestException(
        'Code d’authentification invalide. Veuillez réessayer.',
      );
    }
    return { message: 'La double authentification a été activée avec succès.' };
  }

  @Post('2fa/disable')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Désactiver la double authentification' })
  @ApiResponse({ status: 200, description: '2FA désactivée' })
  @ApiResponse({ status: 423, description: 'Trop de codes 2FA invalides' })
  async disableTwoFactor(
    @CurrentUser() current: AuthenticatedUser,
    @Body() dto: VerifyTwoFactorDto,
  ): Promise<{ message: string }> {
    const result = await this.disableTwoFactorUseCase.execute(
      current.id,
      dto.code,
    );
    if (!result.ok) {
      if (result.error.code === 'TWO_FACTOR_LOCKED') {
        throw twoFactorLockedException(result.error.until);
      }
      throw new BadRequestException('Code d’authentification invalide.');
    }
    return { message: 'La double authentification a été désactivée.' };
  }

  @Get('me/export')
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Exporter toutes les données personnelles (Art. 20 RGPD)',
  })
  @ApiResponse({ status: 200, description: 'Données personnelles exportées' })
  async exportMyData(
    @CurrentUser() current: AuthenticatedUser,
  ): Promise<UserDataExport> {
    const result = await this.exportUserDataUseCase.execute(current.id);
    if (!result.ok) {
      throw new UnauthorizedException('Utilisateur introuvable.');
    }
    return result.value;
  }

  @Post('me/delete-account')
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Supprimer définitivement le compte et les données (Art. 17 RGPD)',
  })
  @ApiResponse({ status: 200, description: 'Compte supprimé définitivement' })
  @ApiResponse({ status: 400, description: 'Mot de passe incorrect' })
  async deleteMyAccount(
    @CurrentUser() current: AuthenticatedUser,
    @Body() dto: DeleteAccountDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<{ message: string }> {
    const result = await this.deleteAccountUseCase.execute(
      current.id,
      dto.password,
    );
    if (!result.ok) {
      if (result.error.code === 'INVALID_PASSWORD') {
        throw new BadRequestException(
          'Mot de passe incorrect. Impossible de supprimer le compte.',
        );
      }
      if (result.error.code === 'PASSWORD_NOT_SET') {
        throw new BadRequestException({
          code: 'PASSWORD_NOT_SET',
          message:
            'Ce compte n’a pas de mot de passe : confirmez la suppression avec le lien envoyé par e-mail.',
        });
      }
      throw new UnauthorizedException('Utilisateur introuvable.');
    }

    response.clearCookie(
      REFRESH_COOKIE_NAME,
      clearRefreshCookieOptions(this.isProduction()),
    );

    return {
      message:
        'Votre compte et toutes vos données personnelles associées ont été définitivement supprimés conformément à l’Article 17 du RGPD.',
    };
  }

  @Post('me/delete-account/request-email')
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { ttl: ONE_MINUTE, limit: 3 } })
  @ApiOperation({
    summary:
      'Recevoir par e-mail un lien de confirmation de suppression (comptes sans mot de passe, ou au choix)',
  })
  @ApiResponse({
    status: 200,
    description: 'Lien envoyé à l’adresse du compte',
  })
  async requestAccountDeletion(
    @CurrentUser() current: AuthenticatedUser,
  ): Promise<{ message: string }> {
    const result = await this.requestAccountDeletionUseCase.execute(current.id);
    if (!result.ok) {
      throw new UnauthorizedException('Utilisateur introuvable.');
    }
    return {
      message:
        'Un lien de confirmation, valable 30 minutes, vient d’être envoyé à l’adresse de votre compte.',
    };
  }

  @Public()
  @Post('delete-account/confirm')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { ttl: ONE_MINUTE, limit: 10 } })
  @ApiOperation({
    summary:
      'Confirmer la suppression avec le lien reçu par e-mail (Art. 17 RGPD)',
  })
  @ApiResponse({ status: 200, description: 'Compte supprimé définitivement' })
  @ApiResponse({
    status: 400,
    description: 'Lien invalide, expiré ou déjà utilisé',
  })
  async confirmAccountDeletion(
    @Body() dto: ConfirmAccountDeletionDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<{ message: string }> {
    const result = await this.confirmAccountDeletionUseCase.execute(dto.token);
    if (!result.ok) {
      throw new BadRequestException(
        'Ce lien de suppression est invalide, a expiré ou a déjà été utilisé.',
      );
    }

    response.clearCookie(
      REFRESH_COOKIE_NAME,
      clearRefreshCookieOptions(this.isProduction()),
    );
    return {
      message:
        'Votre compte et toutes vos données personnelles associées ont été définitivement supprimés conformément à l’Article 17 du RGPD.',
    };
  }

  @Public()
  @Post('magic-link/request')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { ttl: ONE_MINUTE, limit: 3 } })
  @ApiOperation({ summary: 'Demander un lien magique de connexion par e-mail' })
  @ApiResponse({
    status: 200,
    description: 'Lien magique envoyé si le compte existe',
  })
  async requestMagicLink(
    @Body() dto: RequestMagicLinkDto,
  ): Promise<{ message: string }> {
    await this.requestMagicLinkUseCase.execute(dto.email);
    return {
      message:
        'Si un compte actif existe pour cet e-mail, un lien de connexion magique vient de vous être envoyé.',
    };
  }

  @Public()
  @Post('magic-link/verify')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { ttl: ONE_MINUTE, limit: 10 } })
  @ApiOperation({
    summary: 'Valider un lien magique et connecter l’utilisateur',
  })
  @ApiResponse({ status: 200, description: 'Connexion réussie' })
  @ApiResponse({ status: 400, description: 'Token invalide ou expiré' })
  @ApiResponse({ status: 401, description: 'Code 2FA requis ou invalide' })
  @ApiResponse({ status: 423, description: 'Trop de codes 2FA invalides' })
  async verifyMagicLink(
    @Body() dto: VerifyMagicLinkDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<LoginResponseDto> {
    const result = await this.verifyMagicLinkUseCase.execute(
      dto.token,
      dto.twoFactorCode,
      readUserAgent(request),
    );

    if (result.ok) {
      this.sendTokenPair(result.value.tokens, request, response);
      return {
        accessToken: result.value.tokens.accessToken,
        user: UserResponseDto.fromEntity(result.value.user),
      };
    }

    const { error } = result;
    switch (error.code) {
      case 'INVALID_OR_EXPIRED_TOKEN':
      case 'USER_NOT_FOUND':
        throw new BadRequestException(
          'Le lien magique est invalide ou a expiré. Veuillez en demander un nouveau.',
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
        throw new UnauthorizedException(
          'Code d’authentification à deux facteurs invalide ou expiré.',
        );
      case 'TWO_FACTOR_LOCKED':
        throw twoFactorLockedException(error.until);
      default: {
        const exhaustive: never = error;
        throw new Error(`Cas de magic-link non traité : ${String(exhaustive)}`);
      }
    }
  }
}
