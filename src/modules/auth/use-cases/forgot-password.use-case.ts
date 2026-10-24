import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ok, type Result } from '../../../shared/result';
import { User } from '../../users/entities/user.entity';
import { MailService } from '../../../core/mail/mail.service';
import { TokenService } from '../services/token.service';

@Injectable()
export class ForgotPasswordUseCase {
  private readonly logger = new Logger(ForgotPasswordUseCase.name);

  constructor(
    @InjectRepository(User)
    private readonly users: Repository<User>,
    private readonly tokenService: TokenService,
    private readonly mailService: MailService,
  ) {}

  async execute(rawEmail: string): Promise<Result<void, never>> {
    const email = rawEmail.trim().toLowerCase();
    const user = await this.users.findOne({ where: { email } });

    if (!user) {
      this.logger.debug(
        `Password reset requested for non-existing email: ${email}`,
      );
      // Retour silencieux pour éviter l'énumération de comptes
      return ok(undefined);
    }

    try {
      const token = await this.tokenService.generatePasswordResetToken(
        user.id,
        user.email,
      );
      await this.mailService.sendPasswordResetEmail(
        user.email,
        user.firstName,
        token,
      );
    } catch (error) {
      this.logger.error(
        `Failed to generate/send reset password email: ${String(error)}`,
      );
    }

    return ok(undefined);
  }
}
