import { Module } from '@nestjs/common';
import { AuthController } from './controllers/auth.controller';
import { UsersModule } from '../users/users.module';
import { SignupUseCase } from './use-cases/signup.use-case';
import { PasswordHasherService } from './services/password-hasher.service';

@Module({
  imports: [UsersModule],
  controllers: [AuthController],
  providers: [SignupUseCase, PasswordHasherService],
})
export class AuthModule {}
