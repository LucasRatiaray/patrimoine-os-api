import {
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  HttpCode,
  HttpException,
  HttpStatus,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { LoginDto } from '../dto/login.dto';
import { LoginResponseDto } from '../dto/login-response.dto';
import { SignupDto } from '../dto/signup.dto';
import { UserResponseDto } from '../dto/user-response.dto';
import { LoginUseCase } from '../use-cases/login.use-case';
import { SignupUseCase } from '../use-cases/signup.use-case';
import { Throttle } from '@nestjs/throttler';

const ONE_MINUTE = 60_000;
const ONE_HOUR = 60 * ONE_MINUTE;

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly signupUseCase: SignupUseCase,
    private readonly loginUseCase: LoginUseCase,
  ) {}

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

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { ttl: ONE_MINUTE, limit: 5 } })
  @ApiOperation({ summary: 'Se connecter et obtenir un token d’accès' })
  @ApiResponse({ status: 200, type: LoginResponseDto })
  @ApiResponse({ status: 401, description: 'Identifiants invalides' })
  @ApiResponse({ status: 403, description: 'Compte suspendu ou bloqué' })
  @ApiResponse({ status: 423, description: 'Compte temporairement verrouillé' })
  async login(@Body() dto: LoginDto): Promise<LoginResponseDto> {
    const result = await this.loginUseCase.execute(dto);

    if (result.ok) {
      return result.value;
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
}
