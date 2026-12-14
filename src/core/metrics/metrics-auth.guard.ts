import { timingSafeEqual } from 'node:crypto';
import {
  CanActivate,
  ExecutionContext,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import type { Env } from '../config/env.config';

/**
 * Protège `/metrics` (consommé par Prometheus, jamais par un navigateur).
 * - `METRICS_TOKEN` défini : exige `Authorization: Bearer <token>`.
 * - absent en production : l'endpoint répond 404 (désactivé).
 * - absent en développement : ouvert, pour le Prometheus local.
 */
@Injectable()
export class MetricsAuthGuard implements CanActivate {
  constructor(private readonly config: ConfigService<Env, true>) {}

  canActivate(context: ExecutionContext): boolean {
    const expected = this.config.get('METRICS_TOKEN', { infer: true });

    if (!expected) {
      if (this.config.get('NODE_ENV', { infer: true }) === 'production') {
        throw new NotFoundException();
      }
      return true;
    }

    const header = context.switchToHttp().getRequest<Request>()
      .headers.authorization;
    const [scheme, token] = header?.split(' ') ?? [];
    if (scheme?.toLowerCase() !== 'bearer' || !token) {
      throw new UnauthorizedException();
    }

    const a = Buffer.from(token);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      throw new UnauthorizedException();
    }
    return true;
  }
}
