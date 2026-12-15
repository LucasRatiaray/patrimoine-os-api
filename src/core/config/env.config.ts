import { z } from 'zod';

// Une variable présente mais vide (ex. `SENTRY_DSN=` dans docker compose)
// vaut « non définie ».
const optionalUrl = z.preprocess(
  (value) => (value === '' ? undefined : value),
  z.url().optional(),
);

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']),
  PORT: z.coerce.number().int().positive().max(65535),
  HOST: z.string().min(1),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']),

  // Une ou plusieurs origines séparées par des virgules, ex. le site web et
  // l'aperçu web de l'app mobile : http://localhost:5173,http://localhost:8081
  CORS_ORIGIN: z
    .string()
    .transform((value) =>
      value
        .split(',')
        .map((origin) => origin.trim())
        .filter((origin) => origin.length > 0),
    )
    .pipe(z.array(z.url()).min(1)),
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

  // Jeton Bearer pour /metrics (Prometheus). Sans lui, l'endpoint est fermé en
  // production (404) et ouvert en développement.
  METRICS_TOKEN: z.preprocess(
    (v) => (v === '' ? undefined : v),
    z.string().min(16).optional(),
  ),

  // Mail / SMTP
  SMTP_HOST: z.string().default('localhost'),
  SMTP_PORT: z.coerce.number().int().positive().max(65535).default(1026),
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  MAIL_FROM: z.string().default('PatrimoineOS <no-reply@patrimoine-os.fr>'),
  // Boîte qui reçoit les messages du formulaire de contact (demandes RGPD
  // comprises). Sans elle, le formulaire répond 503 au lieu de perdre le message.
  CONTACT_EMAIL: z.preprocess(
    (v) => (v === '' ? undefined : v),
    z.email().optional(),
  ),
  FRONTEND_URL: z.string().url().default('http://localhost:5173'),

  // Connexion Google (OpenID Connect) : désactivée si l'un des trois manque.
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  GOOGLE_REDIRECT_URI: optionalUrl,
  // Points d'accès Google ; modifiables pour tester contre un fournisseur local.
  GOOGLE_AUTH_URL: z
    .url()
    .default('https://accounts.google.com/o/oauth2/v2/auth'),
  GOOGLE_TOKEN_URL: z.url().default('https://oauth2.googleapis.com/token'),
  GOOGLE_JWKS_URL: z
    .url()
    .default('https://www.googleapis.com/oauth2/v3/certs'),
  GOOGLE_ISSUER: z.string().default('https://accounts.google.com'),

  // Notifications push (service Expo) : jeton facultatif, requis seulement si
  // la « sécurité renforcée des notifications » est activée sur le projet Expo.
  EXPO_ACCESS_TOKEN: z.string().optional(),

  // Fichiers déposés (photos, documents)
  UPLOAD_DIR: z.string().min(1).default('storage/uploads'),

  // Production
  // Nombre de proxys de confiance devant l'API (Traefik : 1). Sans ça, toutes
  // les requêtes semblent venir du proxy : limites de débit partagées.
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),
  // Applique les migrations en attente au démarrage (image Docker).
  DB_RUN_MIGRATIONS: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  // Signalement des erreurs (Sentry ou GlitchTip) : désactivé sans DSN.
  SENTRY_DSN: optionalUrl,
  SENTRY_ENVIRONMENT: z.string().default('development'),
  APP_RELEASE: z.string().optional(),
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
