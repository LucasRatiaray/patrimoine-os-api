import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../../core/config/env.config';
import { MailService } from '../../../core/mail/mail.service';
import { err, ok, type Result } from '../../../shared/result';
import {
  CONTACT_SUBJECTS,
  type ContactMessageDto,
} from '../dto/contact-message.dto';

export type ContactError = 'NOT_CONFIGURED' | 'DELIVERY_FAILED';

/**
 * Transmet par e-mail un message du formulaire de contact. Rien n'est
 * enregistré en base : le message n'existe que dans la boîte de réception.
 */
@Injectable()
export class SendContactMessageUseCase {
  private readonly logger = new Logger(SendContactMessageUseCase.name);

  constructor(
    private readonly config: ConfigService<Env, true>,
    private readonly mailService: MailService,
  ) {}

  async execute(dto: ContactMessageDto): Promise<Result<void, ContactError>> {
    const recipient = this.config.get('CONTACT_EMAIL', { infer: true });
    if (!recipient) {
      this.logger.error('CONTACT_EMAIL manquant : message de contact refusé.');
      return err('NOT_CONFIGURED');
    }

    const sent = await this.mailService.sendContactMessageEmail(recipient, {
      name: dto.name,
      email: dto.email,
      subject: CONTACT_SUBJECTS[dto.subject],
      message: dto.message,
    });
    return sent ? ok(undefined) : err('DELIVERY_FAILED');
  }
}
