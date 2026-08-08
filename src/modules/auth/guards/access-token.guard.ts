import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { Request } from 'express';
import { IS_PUBLIC_KEY } from '../../../shared/decorators/public.decorator';
import { UserRole } from '../../users/entities/user.entity';
import type { RequestWithUser } from '../types/authenticated-user';

type AccessTokenPayload = { sub: string; role: UserRole };

function extractBearerToken(request: Request): string | null {
  const header = request.headers.authorization;

  if (header === undefined) {
    return null;
  }

  const [scheme, token] = header.split(' ');

  // RFC 7235 : le schéma d'authentification est insensible à la casse.
  return scheme?.toLowerCase() === 'bearer' && token ? token : null;
}

@Injectable()
export class AccessTokenGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest<Request>();
    const token = extractBearerToken(request);

    if (token === null) {
      throw new UnauthorizedException('Authentification requise.');
    }

    let payload: AccessTokenPayload;
    try {
      payload = await this.jwt.verifyAsync<AccessTokenPayload>(token);
    } catch {
      throw new UnauthorizedException('Authentification requise.');
    }

    (request as RequestWithUser).user = { id: payload.sub, role: payload.role };

    return true;
  }
}
