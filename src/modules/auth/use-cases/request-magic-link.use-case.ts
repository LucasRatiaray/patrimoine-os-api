import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { TokenService } from '../services/token.service';
import { MailService } from '../../../core/mail/mail.service';
import { ok, type Result } from '../../../shared/result';

@Injectable()
export class RequestMagicLinkUseCase {
  private readonly logger = new Logger(RequestMagicLinkUseCase.name);

  constructor(
    @InjectRepository(User)
    private readonly users: Repository<User>,
    private readonly tokenService: TokenService,
    private readonly mailService: MailService,
  ) {}

  async execute(email: string): Promise<Result<void, never>> {
    const user = await this.users.findOne({ where: { email } });

    if (!user || !user.isActive()) {
      // Pour des raisons de confidentialité, ne pas divulguer si l'e-mail existe
      return ok(undefined);
    }

    try {
      const token = await this.tokenService.generateMagicLinkToken(
        user.id,
        user.email,
      );
      await this.mailService.sendMagicLinkEmail(
        user.email,
        user.firstName,
        token,
      );
    } catch (error) {
      this.logger.error(
        `Failed to generate or send magic link for ${email}: ${String(error)}`,
      );
    }

    return ok(undefined);
  }
}
