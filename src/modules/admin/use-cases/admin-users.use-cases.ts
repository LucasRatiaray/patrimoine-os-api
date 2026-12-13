import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, IsNull, Repository } from 'typeorm';
import { err, ok, type Result } from '../../../shared/result';
import { RefreshToken } from '../../auth/entities/refresh-token.entity';
import { User, UserRole, UserStatus } from '../../users/entities/user.entity';
import {
  AdminUserDto,
  type AdminUserPageDto,
  type ListAdminUsersQueryDto,
} from '../dto/admin.dto';

export type AdminUserActionError =
  | { code: 'USER_NOT_FOUND' }
  | { code: 'CANNOT_CHANGE_SELF' }
  | { code: 'CANNOT_CHANGE_ADMIN' };

/** Échappe les jokers de LIKE pour une recherche littérale. */
const escapeLike = (value: string) => value.replace(/[\\%_]/g, (c) => `\\${c}`);

@Injectable()
export class ListAdminUsersUseCase {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
  ) {}

  async execute(
    query: ListAdminUsersQueryDto,
    now = new Date(),
  ): Promise<AdminUserPageDto> {
    const qb = this.users.createQueryBuilder('u');

    const search = query.search?.trim();
    if (search) {
      qb.andWhere(
        `(u.email ILIKE :term OR u.first_name ILIKE :term OR u.last_name ILIKE :term
          OR (u.first_name || ' ' || u.last_name) ILIKE :term)`,
        { term: `%${escapeLike(search)}%` },
      );
    }
    if (query.role !== 'all') {
      qb.andWhere('u.role = :role', { role: query.role });
    }
    switch (query.status) {
      case 'active':
        qb.andWhere('u.status = :active', { active: UserStatus.Active });
        break;
      case 'suspended':
        qb.andWhere('u.status <> :active', { active: UserStatus.Active });
        break;
      case 'locked':
        qb.andWhere('u.locked_until > :now', { now });
        break;
      case 'unverified':
        qb.andWhere('u.email_verified_at IS NULL');
        break;
    }

    const [users, total] = await qb
      .orderBy('u.created_at', 'DESC')
      .addOrderBy('u.id', 'ASC')
      .skip((query.page - 1) * query.pageSize)
      .take(query.pageSize)
      .getManyAndCount();

    return {
      items: users.map((user) => AdminUserDto.fromEntity(user, now)),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }
}

/**
 * Actions d'administration sur un compte. Un administrateur ne peut agir ni
 * sur son propre compte ni sur celui d'un autre administrateur.
 */
@Injectable()
export class AdminUserActionsUseCase {
  private readonly logger = new Logger(AdminUserActionsUseCase.name);

  constructor(private readonly dataSource: DataSource) {}

  /** Suspend (et déconnecte partout) ou réactive un compte. */
  setStatus(
    adminId: string,
    userId: string,
    status: UserStatus.Active | UserStatus.Suspended,
  ): Promise<Result<AdminUserDto, AdminUserActionError>> {
    return this.dataSource.transaction(async (manager) => {
      const found = await this.findTarget(
        manager.getRepository(User),
        adminId,
        userId,
      );
      if (!found.ok) return found;
      const user = found.value;

      user.status = status;
      await manager.save(user);

      if (status === UserStatus.Suspended) {
        // Les jetons d'accès en cours expirent d'eux-mêmes ; on coupe le
        // renouvellement pour que la suspension prenne effet rapidement.
        await manager.update(
          RefreshToken,
          { userId: user.id, revokedAt: IsNull() },
          { revokedAt: new Date() },
        );
      }

      this.logger.log(
        { adminId, userId: user.id, status },
        status === UserStatus.Suspended ? 'Compte suspendu' : 'Compte réactivé',
      );
      return ok(AdminUserDto.fromEntity(user));
    });
  }

  /** Lève le verrouillage posé après trop d'échecs de connexion. */
  async unlock(
    adminId: string,
    userId: string,
  ): Promise<Result<AdminUserDto, AdminUserActionError>> {
    const repository = this.dataSource.getRepository(User);
    const found = await this.findTarget(repository, adminId, userId);
    if (!found.ok) return found;
    const user = found.value;

    user.failedLoginCount = 0;
    user.lockedUntil = null;
    await repository.save(user);

    this.logger.log({ adminId, userId: user.id }, 'Compte déverrouillé');
    return ok(AdminUserDto.fromEntity(user));
  }

  private async findTarget(
    repository: Repository<User>,
    adminId: string,
    userId: string,
  ): Promise<Result<User, AdminUserActionError>> {
    if (userId === adminId) return err({ code: 'CANNOT_CHANGE_SELF' });
    const user = await repository.findOne({ where: { id: userId } });
    if (user === null) return err({ code: 'USER_NOT_FOUND' });
    if (user.role === UserRole.Admin)
      return err({ code: 'CANNOT_CHANGE_ADMIN' });
    return ok(user);
  }
}
