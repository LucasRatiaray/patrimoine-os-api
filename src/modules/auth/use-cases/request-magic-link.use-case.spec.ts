import type { Repository } from 'typeorm';
import { User } from '../../users/entities/user.entity';
import type { TokenService } from '../services/token.service';
import { MailService } from '../../../core/mail/mail.service';
import { RequestMagicLinkUseCase } from './request-magic-link.use-case';

describe('RequestMagicLinkUseCase', () => {
  let useCase: RequestMagicLinkUseCase;
  let users: { findOne: jest.Mock };
  let tokenService: { generateMagicLinkToken: jest.Mock };
  let mailService: { sendMagicLinkEmail: jest.Mock };

  beforeEach(() => {
    users = { findOne: jest.fn() };
    tokenService = {
      generateMagicLinkToken: jest.fn().mockResolvedValue('token-magic-123'),
    };
    mailService = { sendMagicLinkEmail: jest.fn().mockResolvedValue(true) };

    useCase = new RequestMagicLinkUseCase(
      users as unknown as Repository<User>,
      tokenService as unknown as TokenService,
      mailService as unknown as MailService,
    );
  });

  it('génère un token et envoie un e-mail si l’utilisateur existe et est actif', async () => {
    users.findOne.mockResolvedValue({
      id: 'user-1',
      email: 'ada@example.com',
      firstName: 'Ada',
      isActive: () => true,
    });

    const result = await useCase.execute('ada@example.com');

    expect(result.ok).toBe(true);
    expect(tokenService.generateMagicLinkToken).toHaveBeenCalledWith(
      'user-1',
      'ada@example.com',
    );
    expect(mailService.sendMagicLinkEmail).toHaveBeenCalledWith(
      'ada@example.com',
      'Ada',
      'token-magic-123',
    );
  });

  it('ne divulgue pas si l’utilisateur n’existe pas et n’envoie pas d’email', async () => {
    users.findOne.mockResolvedValue(null);

    const result = await useCase.execute('inconnu@example.com');

    expect(result.ok).toBe(true);
    expect(tokenService.generateMagicLinkToken).not.toHaveBeenCalled();
    expect(mailService.sendMagicLinkEmail).not.toHaveBeenCalled();
  });
});
