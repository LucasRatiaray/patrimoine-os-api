import { Module } from '@nestjs/common';
import { PrivacyModule } from '../privacy/privacy.module';
import { AccountEraser } from './services/account-eraser.service';
import { AuthController } from './controllers/auth.controller';
import { UsersModule } from '../users/users.module';
import { SignupUseCase } from './use-cases/signup.use-case';
import { PasswordHasherService } from './services/password-hasher.service';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule, ConfigService } from '@nestjs/config';
import type { Env } from '../../core/config/env.config';
import { LoginUseCase } from './use-cases/login.use-case';
import { GetMeUseCase } from './use-cases/get-me.use-case';
import { APP_GUARD } from '@nestjs/core';
import { AccessTokenGuard } from './guards/access-token.guard';
import { RolesGuard } from './guards/roles.guard';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RefreshToken } from './entities/refresh-token.entity';
import { TokenService } from './services/token.service';
import { RefreshUseCase } from './use-cases/refresh.use-case';
import { LogoutUseCase } from './use-cases/logout.use-case';

import { VerifyEmailUseCase } from './use-cases/verify-email.use-case';
import { ForgotPasswordUseCase } from './use-cases/forgot-password.use-case';
import { ResetPasswordUseCase } from './use-cases/reset-password.use-case';
import { ResendVerificationUseCase } from './use-cases/resend-verification.use-case';
import { TwoFactorAttemptsService } from './services/two-factor-attempts.service';
import { TwoFactorService } from './services/two-factor.service';
import {
  SetupTwoFactorUseCase,
  EnableTwoFactorUseCase,
  DisableTwoFactorUseCase,
} from './use-cases/two-factor.use-cases';
import { ExportUserDataUseCase } from './use-cases/export-user-data.use-case';
import {
  ConfirmAccountDeletionUseCase,
  DeleteAccountUseCase,
  RequestAccountDeletionUseCase,
} from './use-cases/delete-account.use-case';
import { RequestMagicLinkUseCase } from './use-cases/request-magic-link.use-case';
import { VerifyMagicLinkUseCase } from './use-cases/verify-magic-link.use-case';

import { GoogleAuthController } from './controllers/google-auth.controller';
import { GoogleOAuthClient } from './oauth/google-oauth.client';
import {
  CompleteGoogleLoginUseCase,
  GoogleSignInUseCase,
} from './use-cases/google-login.use-cases';

@Module({
  imports: [
    UsersModule,
    PrivacyModule,
    TypeOrmModule.forFeature([RefreshToken]),
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        secret: config.get('JWT_ACCESS_SECRET', { infer: true }),
        signOptions: {
          expiresIn: config.get('JWT_ACCESS_TTL', { infer: true }),
        },
      }),
    }),
  ],
  controllers: [AuthController, GoogleAuthController],
  providers: [
    SignupUseCase,
    LoginUseCase,
    AccountEraser,
    RequestAccountDeletionUseCase,
    ConfirmAccountDeletionUseCase,
    GoogleOAuthClient,
    GoogleSignInUseCase,
    CompleteGoogleLoginUseCase,
    GetMeUseCase,
    RefreshUseCase,
    LogoutUseCase,
    VerifyEmailUseCase,
    ForgotPasswordUseCase,
    ResetPasswordUseCase,
    ResendVerificationUseCase,
    TwoFactorService,
    TwoFactorAttemptsService,
    SetupTwoFactorUseCase,
    EnableTwoFactorUseCase,
    DisableTwoFactorUseCase,
    ExportUserDataUseCase,
    DeleteAccountUseCase,
    RequestMagicLinkUseCase,
    VerifyMagicLinkUseCase,
    PasswordHasherService,
    TokenService,
    // L'ordre compte : authentifier avant de vérifier le rôle.
    { provide: APP_GUARD, useClass: AccessTokenGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
})
export class AuthModule {}
