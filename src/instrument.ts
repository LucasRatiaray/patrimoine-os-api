import * as Sentry from '@sentry/node';

/**
 * Signalement des erreurs vers Sentry ou GlitchTip (même protocole).
 * Chargé avant tout le reste de l'application ; sans SENTRY_DSN, rien n'est
 * envoyé. Aucune donnée personnelle : ni cookies, ni en-têtes, ni corps.
 */
const dsn = process.env.SENTRY_DSN;

if (dsn) {
  Sentry.init({
    dsn,
    environment: process.env.SENTRY_ENVIRONMENT ?? 'production',
    release: process.env.APP_RELEASE,
    tracesSampleRate: 0,
    beforeSend(event) {
      if (event.request) {
        delete event.request.cookies;
        delete event.request.headers;
        delete event.request.data;
      }
      return event;
    },
  });
}
