# 📈 Observabilité & Monitoring — PatrimoineOS

Cette stack répond aux exigences de la **page 3 du sujet Projet Annuel** :
1. **État de santé des conteneurs & Métriques** : Prometheus, Grafana, Uptime Kuma, NestJS Terminus.
2. **Signalement des erreurs** : Sentry / GlitchTip via `AllExceptionsFilter` avec génération d'un `errorId` traçable.
3. **Analytique RGPD** : Service d'analytique `AnalyticsService` respectueux de la vie privée (ePrivacy / CNIL) avec intégration Plausible & Matomo conditionnée au consentement utilisateur.

---

## 🏗️ Architecture d'Observabilité

```
┌─────────────────────────────────────────────────────────────┐
│                       PatrimoineOS                          │
│                                                             │
│  patrimoine-os-web          patrimoine-os-api (NestJS)      │
│  - ErrorBoundary (Sentry)   - /metrics (prom-client)        │
│  - AnalyticsService (RGPD)  - /health & /health/detailed    │
│                             - AllExceptionsFilter (Sentry)  │
└──────────────┬──────────────────────────────┬───────────────┘
               │                              │
               ▼ Scrape (10s)                 ▼ Scrape (15s)
     ┌──────────────────┐           ┌──────────────────┐
     │    Prometheus    │           │   Uptime Kuma    │
     │   (Port 9090)    │           │   (Port 3005)    │
     └────────┬─────────┘           └──────────────────┘
              │ Visualisation
              ▼
     ┌──────────────────┐
     │     Grafana      │
     │   (Port 3002)    │
     │ Dashboards auto  │
     └──────────────────┘
```

---

## 🚀 Démarrage de la Stack de Monitoring

Depuis la racine du projet :

```bash
docker compose -f monitoring/docker-compose.monitoring.yml up -d
```

Pour arrêter la stack :
```bash
docker compose -f monitoring/docker-compose.monitoring.yml down
```

---

## 🖥️ Accès aux Outils

| Service | URL | Identifiants | Rôle |
| :--- | :--- | :--- | :--- |
| **Grafana** | [http://localhost:3002](http://localhost:3002) | `admin` / `admin` | Visualisation des dashboards (RPS, latence p95, mémoire heap, CPU, auth). |
| **Prometheus** | [http://localhost:9090](http://localhost:9090) | Aucun | Collecte et stockage TSDB des métriques de l'API. |
| **Uptime Kuma** | [http://localhost:3005](http://localhost:3005) | À créer au premier lancement | Surveillance de la disponibilité (Frontend, API, Postgres, Mailpit). |
| **API Health** | [http://localhost:3000/api/v1/health](http://localhost:3000/api/v1/health) | Public | Bilan de santé Terminus (Postgres + Mémoire heap). |
| **API Metrics** | [http://localhost:3000/api/v1/metrics](http://localhost:3000/api/v1/metrics) | Public | Endpoint brut au format Prometheus. |

---

## 📊 Métriques collectées par Prometheus

* **HTTP Performance** :
  * `patrimoine_http_requests_total` : Nombre total de requêtes (labels: `method`, `route`, `status_code`).
  * `patrimoine_http_request_duration_seconds` : Histogramme des temps de réponse (latence p50, p90, p95, p99).
* **Système & Runtime Node.js** :
  * `patrimoine_nodejs_heap_size_used_bytes` : Mémoire heap utilisée.
  * `patrimoine_process_cpu_user_seconds_total` & `system` : Utilisation CPU.
  * `patrimoine_nodejs_eventloop_lag_seconds` : Santé de l'event loop.
* **Métriques Métier & Sécurité** :
  * `patrimoine_auth_events_total` : Suivi des événements d'authentification (`login`, `2fa`, `magic_link`).

---

## 🛡️ Gestion des Erreurs & Sentry

* **Backend (`patrimoine-os-api`)** :
  * Le filtre global `AllExceptionsFilter` intercepte toutes les exceptions 500.
  * Génère un identifiant unique `errorId` (ex: `err_a1b2c3d4`) retourné au client.
  * Transmet l'incident vers Sentry/GlitchTip si `SENTRY_DSN` est défini dans l'environnement.
* **Frontend (`patrimoine-os-web`)** :
  * Le composant `ErrorBoundary` englobe l'arbre React, empêchant les crashs complets et rapportant l'erreur avec sa stacktrace vers Sentry.

---

## 🔒 Analytique RGPD (Plausible / Matomo)

* L'analytique est gérée par `AnalyticsService` (`src/services/analyticsService.ts`).
* **Conformité stricte CNIL / ePrivacy** : Aucun tracking n'est effectué sans le consentement explicite de l'utilisateur pour la finalité "analytics".
* Intégration prête à l'emploi avec Plausible (`window.plausible`) ou Matomo (`window._paq`).
