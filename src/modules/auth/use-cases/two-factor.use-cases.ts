import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { err, ok, type Result } from '../../../shared/result';
import { User } from '../../users/entities/user.entity';
import {
  TwoFactorService,
  type GeneratedTwoFactorSecret,
} from '../services/two-factor.service';

@Injectable()
export class SetupTwoFactorUseCase {
  constructor(
    @InjectRepository(User)
    private readonly users: Repository<User>,
    private readonly twoFactor: TwoFactorService,
  ) {}

  async execute(
    userId: string,
  ): Promise<Result<GeneratedTwoFactorSecret, 'USER_NOT_FOUND'>> {
    const user = await this.users.findOne({ where: { id: userId } });
    if (!user) {
      return err('USER_NOT_FOUND');
    }

    const generated = await this.twoFactor.generate(user.email);
    await this.users.update(user.id, {
      twoFactorSecret: generated.secret,
    });

    return ok(generated);
  }
}

@Injectable()
export class EnableTwoFactorUseCase {
  constructor(
    @InjectRepository(User)
    private readonly users: Repository<User>,
    private readonly twoFactor: TwoFactorService,
  ) {}

  async execute(
    userId: string,
    code: string,
  ): Promise<Result<void, 'USER_NOT_FOUND' | 'INVALID_CODE' | 'NO_SECRET'>> {
    const user = await this.users
      .createQueryBuilder('user')
      .addSelect('user.twoFactorSecret')
      .where('user.id = :id', { id: userId })
      .getOne();

    if (!user) {
      return err('USER_NOT_FOUND');
    }

    if (!user.twoFactorSecret) {
      return err('NO_SECRET');
    }

    const isValid = this.twoFactor.verify(code, user.twoFactorSecret);
    if (!isValid) {
      return err('INVALID_CODE');
    }

    await this.users.update(user.id, {
      twoFactorEnabled: true,
    });

    return ok(undefined);
  }
}

@Injectable()
export class DisableTwoFactorUseCase {
  constructor(
    @InjectRepository(User)
    private readonly users: Repository<User>,
    private readonly twoFactor: TwoFactorService,
  ) {}

  async execute(
    userId: string,
    code: string,
  ): Promise<Result<void, 'USER_NOT_FOUND' | 'INVALID_CODE' | 'NOT_ENABLED'>> {
    const user = await this.users
      .createQueryBuilder('user')
      .addSelect('user.twoFactorSecret')
      .where('user.id = :id', { id: userId })
      .getOne();

    if (!user) {
      return err('USER_NOT_FOUND');
    }

    if (!user.twoFactorEnabled || !user.twoFactorSecret) {
      return err('NOT_ENABLED');
    }

    const isValid = this.twoFactor.verify(code, user.twoFactorSecret);
    if (!isValid) {
      return err('INVALID_CODE');
    }

    await this.users.update(user.id, {
      twoFactorEnabled: false,
      twoFactorSecret: null,
    });

    return ok(undefined);
  }
}
