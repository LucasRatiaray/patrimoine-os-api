import { Repository } from 'typeorm';
import { User, UserRole } from '../../users/entities/user.entity';
import { SignupDto } from '../dto/signup.dto';
import { PasswordHasherService } from '../services/password-hasher.service';
import { SignupUseCase } from './signup.use-case';

describe('SignupUseCase', () => {
  let users: jest.Mocked<Pick<Repository<User>, 'create' | 'save'>>;
  let passwordHasher: jest.Mocked<Pick<PasswordHasherService, 'hash'>>;
  let useCase: SignupUseCase;

  const dto: SignupDto = {
    email: 'ada@example.com',
    password: 'Motdepasse!2026',
    firstName: 'Ada',
    lastName: 'Lovelace',
    role: UserRole.Owner,
  };

  beforeEach(() => {
    users = {
      create: jest.fn((input) => input as User),
      save: jest.fn(),
    };
    passwordHasher = { hash: jest.fn().mockResolvedValue('hashed') };

    useCase = new SignupUseCase(
      users as unknown as Repository<User>,
      passwordHasher as unknown as PasswordHasherService,
    );
  });

  it('crée un utilisateur avec un mot de passe haché', async () => {
    users.save.mockResolvedValue({ id: 'user-1', ...dto } as unknown as User);

    const result = await useCase.execute(dto);

    expect(result.ok).toBe(true);
    expect(passwordHasher.hash).toHaveBeenCalledWith(dto.password);
    expect(users.create).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'ada@example.com',
        passwordHash: 'hashed',
        lastPasswordChangeAt: expect.any(Date) as Date,
      }),
    );
  });
});
