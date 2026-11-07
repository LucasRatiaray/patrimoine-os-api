import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']),
  PORT: z.coerce.number().int().positive().max(65535),
  HOST: z.string().min(1),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']),

  CORS_ORIGIN: z.url(),
  // Database
  DB_HOST: z.string().min(1),
  DB_PORT: z.coerce.number().int().positive().max(65535),
  DB_USER: z.string().min(1),
  DB_PASSWORD: z.string().min(1),
  DB_NAME: z.string().min(1),
  DB_LOGGING: z.enum(['true', 'false']).transform((v) => v === 'true'),

  // Auth
  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_ACCESS_TTL: z.string().regex(/^\d+[smhd]$/, {
    message: 'Format attendu : un nombre suivi de s, m, h ou d (ex. 15m).',
  }),

  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().max(90),

  // Mail / SMTP
  SMTP_HOST: z.string().default('localhost'),
  SMTP_PORT: z.coerce.number().int().positive().max(65535).default(1026),
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  MAIL_FROM: z.string().default('PatrimoineOS <no-reply@patrimoine-os.fr>'),
  FRONTEND_URL: z.string().url().default('http://localhost:5173'),

  // Fichiers déposés (photos, documents)
  UPLOAD_DIR: z.string().min(1).default('storage/uploads'),
});

export type Env = z.infer<typeof envSchema>;

export function validateEnv(raw: Record<string, unknown>): Env {
  const result = envSchema.safeParse(raw);

  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('\n - ');
    throw new Error(`Invalid environment configuration:\n - ${details}`);
  }

  return result.data;
}
