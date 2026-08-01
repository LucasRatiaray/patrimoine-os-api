import { config } from 'dotenv';
import { DataSource } from 'typeorm';

config({ path: '.env.dev' });

export default new DataSource({
  type: 'postgres',
  uuidExtension: 'pgcrypto',
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT),
  username: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  entities: ['src/**/*.entity.ts'],
  migrations: ['src/core/database/migrations/*.ts'],
  synchronize: false,
});
