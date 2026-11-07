import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ROLES_KEY } from '../../../shared/decorators/roles.decorator';
import type { UserRole } from '../../users/entities/user.entity';
import type { RequestWithUser } from '../types/authenticated-user';

/**
 * S'exécute après AccessTokenGuard (ordre d'enregistrement des APP_GUARD) :
 * `request.user` est donc renseigné sur toute route non publique.
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<UserRole[] | undefined>(
      ROLES_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (required === undefined || required.length === 0) {
      return true;
    }

    const { user } = context.switchToHttp().getRequest<RequestWithUser>();

    if (user === undefined || !required.includes(user.role)) {
      throw new ForbiddenException('Accès réservé à un autre profil.');
    }

    return true;
  }
}
