import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { err, ok, type Result } from '../../../shared/result';
import { User } from '../../users/entities/user.entity';

export type GetMeError = { code: 'USER_NOT_FOUND' };

@Injectable()
export class GetMeUseCase {
  constructor(
    @InjectRepository(User)
    private readonly users: Repository<User>,
  ) {}

  async execute(userId: string): Promise<Result<User, GetMeError>> {
    const user = await this.users.findOne({ where: { id: userId } });

    if (user === null) {
      return err({ code: 'USER_NOT_FOUND' });
    }

    return ok(user);
  }
}
