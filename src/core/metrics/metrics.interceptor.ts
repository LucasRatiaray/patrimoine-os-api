import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';
import type { Request, Response } from 'express';
import { MetricsService } from './metrics.service';

const UUID_REGEX =
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

@Injectable()
export class MetricsInterceptor implements NestInterceptor {
  constructor(private readonly metricsService: MetricsService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') {
      return next.handle();
    }

    const http = context.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();

    const start = process.hrtime();

    const sanitizeRoute = (): string => {
      const routeObj = req.route as { path?: string } | undefined;
      if (routeObj?.path) {
        return `${req.baseUrl || ''}${routeObj.path}`;
      }
      const rawPath = (req.originalUrl || req.url || 'unknown').split('?')[0];
      return rawPath.replace(UUID_REGEX, ':id');
    };

    return next.handle().pipe(
      tap({
        next: () => {
          const diff = process.hrtime(start);
          const durationSeconds = diff[0] + diff[1] / 1e9;
          const route = sanitizeRoute();
          const statusCode = res.statusCode || 200;

          this.metricsService.recordHttpRequest(
            req.method,
            route,
            statusCode,
            durationSeconds,
          );
        },
        error: (error: { status?: number; getStatus?: () => number }) => {
          const diff = process.hrtime(start);
          const durationSeconds = diff[0] + diff[1] / 1e9;
          const route = sanitizeRoute();
          const statusCode =
            typeof error.getStatus === 'function'
              ? error.getStatus()
              : error.status || 500;

          this.metricsService.recordHttpRequest(
            req.method,
            route,
            statusCode,
            durationSeconds,
          );
        },
      }),
    );
  }
}
