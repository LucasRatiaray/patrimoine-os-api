import {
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
  readUserAgent,
  refreshCookieOptions,
  wantsBodyTransport,
} from './refresh-cookie';
import { Public } from '../../../shared/decorators/public.decorator';
import { CurrentUser } from '../decorators/current-user.decorator';
import { LoginDto } from '../dto/login.dto';
import { LoginResponseDto } from '../dto/login-response.dto';
import { SignupDto } from '../dto/signup.dto';
import { UserResponseDto } from '../dto/user-response.dto';
import type { AuthenticatedUser } from '../types/authenticated-user';
import { GetMeUseCase } from '../use-cases/get-me.use-case';
import { LoginUseCase } from '../use-cases/login.use-case';
import { SignupUseCase } from '../use-cases/signup.use-case';

const ONE_MINUTE = 60_000;
const ONE_HOUR = 60 * ONE_MINUTE;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly signupUseCase: SignupUseCase,
    private readonly loginUseCase: LoginUseCase,
    private readonly getMeUseCase: GetMeUseCase,
    private readonly config: ConfigService<Env, true>,
  ) {}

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
      const { accessToken, refreshToken } = result.value;

      if (wantsBodyTransport(request)) {
        return { accessToken, refreshToken };
      }

      const ttlDays = this.config.get('REFRESH_TOKEN_TTL_DAYS', {
        infer: true,
      });
      response.cookie(
        REFRESH_COOKIE_NAME,
        refreshToken,
        refreshCookieOptions(
          this.config.get('NODE_ENV', { infer: true }) === 'production',
          ttlDays * MS_PER_DAY,
        ),
      );

      return { accessToken };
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
      default: {
        const exhaustive: never = error;
        throw new Error(`Cas de login non traité : ${String(exhaustive)}`);
      }
    }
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
}
