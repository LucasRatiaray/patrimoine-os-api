import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ok, type Result } from '../../../shared/result';
import { User } from '../../users/entities/user.entity';
import { MailService } from '../../../core/mail/mail.service';
import { TokenService } from '../services/token.service';

@Injectable()
export class ResendVerificationUseCase {
  private readonly logger = new Logger(ResendVerificationUseCase.name);

  constructor(
    @InjectRepository(User)
    private readonly users: Repository<User>,
    private readonly tokenService: TokenService,
    private readonly mailService: MailService,
  ) {}

  async execute(rawEmail: string): Promise<Result<void, never>> {
    const email = rawEmail.trim().toLowerCase();
    const user = await this.users.findOne({ where: { email } });

    if (!user || user.emailVerifiedAt) {
      return ok(undefined);
    }

    try {
      const token = await this.tokenService.generateEmailVerificationToken(
        user.id,
        user.email,
      );
      await this.mailService.sendVerificationEmail(
        user.email,
        user.firstName,
        token,
      );
    } catch (error) {
      this.logger.error(
        `Failed to resend verification email to ${email}: ${String(error)}`,
      );
    }

    return ok(undefined);
  }
}
