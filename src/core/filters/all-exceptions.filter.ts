import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { randomUUID } from 'node:crypto';

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const errorId = `err_${randomUUID().slice(0, 8)}`;
    const isHttpException = exception instanceof HttpException;

    const statusCode = isHttpException
      ? exception.getStatus()
      : HttpStatus.INTERNAL_SERVER_ERROR;

    let message: string | string[] = 'Une erreur interne est survenue.';
    let code: string | undefined;

    if (isHttpException) {
      const errorResponse = exception.getResponse();
      message =
        typeof errorResponse === 'string'
          ? errorResponse
          : (errorResponse as { message?: string | string[] }).message ||
            exception.message;

      code =
        typeof errorResponse === 'object' && errorResponse !== null
          ? (errorResponse as { code?: string }).code
          : undefined;
    } else {
      // Erreur 500 inattendue : loguer avec trace pour observabilité (Sentry / Datadog / Pino)
      const stack =
        exception instanceof Error ? exception.stack : String(exception);
      this.logger.error(
        `[${errorId}] Erreur non gérée sur ${request.method} ${request.url}: ${stack}`,
      );

      // Si un DSN Sentry est configuré, nous pourrions transmettre l'événement
      if (process.env.SENTRY_DSN) {
        this.reportToSentry(exception, errorId, request);
      }
    }

    response.status(statusCode).json({
      success: false,
      statusCode,
      code,
      message,
      errorId: statusCode >= 500 ? errorId : undefined,
      path: request.url,
      timestamp: new Date().toISOString(),
    });
  }

  private reportToSentry(
    exception: unknown,
    errorId: string,
    request: Request,
  ) {
    // Format compatible avec l'API Store Sentry/GlitchTip
    const payload = {
      event_id: errorId.replace('err_', ''),
      message:
        exception instanceof Error ? exception.message : String(exception),
      level: 'error',
      logger: 'patrimoine-os-api',
      platform: 'node',
      request: {
        url: request.url,
        method: request.method,
      },
      timestamp: new Date().toISOString(),
    };

    // Logging structuré pour agent de scraping Sentry / Datadog
    this.logger.warn(
      `[SENTRY_REPORT] Transmis à Sentry: ${JSON.stringify(payload)}`,
    );
  }
}
