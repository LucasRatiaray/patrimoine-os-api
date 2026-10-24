import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { err, ok, type Result } from '../../../shared/result';
import { User } from '../../users/entities/user.entity';
import { SignupDto } from '../dto/signup.dto';
import { PasswordHasherService } from '../services/password-hasher.service';

import { MailService } from '../../../core/mail/mail.service';
import { TokenService } from '../services/token.service';

export type SignupError = { code: 'EMAIL_ALREADY_USED' };

/** Code PostgreSQL d'une violation de contrainte unique. */
const UNIQUE_VIOLATION = '23505';

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === UNIQUE_VIOLATION
  );
}

@Injectable()
export class SignupUseCase {
  constructor(
    @InjectRepository(User)
    private readonly users: Repository<User>,
    private readonly passwordHasher: PasswordHasherService,
    private readonly tokenService: TokenService,
    private readonly mailService: MailService,
  ) {}

  async execute(dto: SignupDto): Promise<Result<User, SignupError>> {
    const passwordHash = await this.passwordHasher.hash(dto.password);

    const user = this.users.create({
      email: dto.email,
      firstName: dto.firstName,
      lastName: dto.lastName,
      role: dto.role,
      passwordHash,
      lastPasswordChangeAt: new Date(),
    });

    try {
      const created = await this.users.save(user);

      try {
        const token = await this.tokenService.generateEmailVerificationToken(
          created.id,
          created.email,
        );
        await this.mailService.sendVerificationEmail(
          created.email,
          created.firstName,
          token,
        );
      } catch {
        // Non-blocking: registration succeeds even if email dispatch fails
      }

      return ok(created);
    } catch (error) {
      if (isUniqueViolation(error)) {
        return err({ code: 'EMAIL_ALREADY_USED' });
      }
      throw error;
    }
  }
}
