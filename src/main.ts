// Doit rester le premier import : instrumente le reste de l'application.
import './instrument';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Logger } from 'nestjs-pino';
import cookieParser from 'cookie-parser';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './core/filters/all-exceptions.filter';
import { setupSwagger } from './core/config/swagger.config';
import { SocketIoAdapter } from './core/websocket/socket-io.adapter';
import type { Env } from './core/config/env.config';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
  });
  app.useLogger(app.get(Logger));

  const config = app.get<ConfigService<Env, true>>(ConfigService);

  // Derrière le reverse proxy : l'adresse du client vient de X-Forwarded-For
  // (limites de débit, journaux) et le protocole de X-Forwarded-Proto.
  const trustedProxies = config.get('TRUST_PROXY', { infer: true });
  if (trustedProxies > 0) app.set('trust proxy', trustedProxies);
  // Arrêt propre (SIGTERM) lors d'un redéploiement.
  app.enableShutdownHooks();

  app.setGlobalPrefix('api/v1');
  app.use(cookieParser());
  app.enableCors({
    origin: config.get('CORS_ORIGIN', { infer: true }),
    credentials: true,
  });
  app.useWebSocketAdapter(
    new SocketIoAdapter(app, config.get('CORS_ORIGIN', { infer: true })),
  );
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.useGlobalFilters(new AllExceptionsFilter());
  setupSwagger(app);

  await app.listen(
    config.get('PORT', { infer: true }),
    config.get('HOST', { infer: true }),
  );
}
void bootstrap();
