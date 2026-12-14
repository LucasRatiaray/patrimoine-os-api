import * as Sentry from '@sentry/node';
import type { ErrorEvent } from '@sentry/node';

/**
 * Signalement des erreurs vers Sentry ou GlitchTip (même protocole).
 * Chargé avant tout le reste de l'application ; sans SENTRY_DSN, rien n'est
 * envoyé. Aucune donnée personnelle : ni cookies, ni en-têtes, ni corps, ni
 * paramètres d'URL.
 */
const dsn = process.env.SENTRY_DSN;

/** Retire la query string et le fragment, qui peuvent porter un jeton. */
function stripQuery(url: string): string {
  return url.split(/[?#]/)[0];
}

/**
 * Nettoie un événement avant l'envoi : Sentry joint par défaut les paramètres
 * d'URL (lien de vérification d'e-mail, de réinitialisation, code OAuth...).
 */
export function scrubEvent(event: ErrorEvent): ErrorEvent {
  if (event.request) {
    delete event.request.cookies;
    delete event.request.headers;
    delete event.request.data;
    delete event.request.query_string;
    if (event.request.url) event.request.url = stripQuery(event.request.url);
  }

  for (const breadcrumb of event.breadcrumbs ?? []) {
    const data = breadcrumb.data;
    if (!data) continue;
    delete data['http.query'];
    delete data['http.fragment'];
    if (typeof data.url === 'string') data.url = stripQuery(data.url);
  }

  return event;
}

if (dsn) {
  Sentry.init({
    dsn,
    environment: process.env.SENTRY_ENVIRONMENT ?? 'production',
    release: process.env.APP_RELEASE,
    tracesSampleRate: 0,
    beforeSend: scrubEvent,
  });
}
