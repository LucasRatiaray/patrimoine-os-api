import { join } from 'node:path';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import type { Env } from '../config/env.config';

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        type: 'postgres',
        uuidExtension: 'pgcrypto',
        host: config.get('DB_HOST', { infer: true }),
        port: config.get('DB_PORT', { infer: true }),
        username: config.get('DB_USER', { infer: true }),
        password: config.get('DB_PASSWORD', { infer: true }),
        database: config.get('DB_NAME', { infer: true }),
        logging: config.get('DB_LOGGING', { infer: true }),
        autoLoadEntities: true,
        synchronize: false,
        // Migrations compilées (dist) : appliquées au démarrage si demandé.
        migrations: [join(__dirname, 'migrations', '*.js')],
        migrationsRun: config.get('DB_RUN_MIGRATIONS', { infer: true }),
      }),
    }),
  ],
})
export class DatabaseModule {}
