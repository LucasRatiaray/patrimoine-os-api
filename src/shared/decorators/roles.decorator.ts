import { SetMetadata } from '@nestjs/common';
import type { UserRole } from '../../modules/users/entities/user.entity';

export const ROLES_KEY = 'roles';

/** Restreint une route (ou un contrôleur) aux rôles listés. */
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES_KEY, roles);
