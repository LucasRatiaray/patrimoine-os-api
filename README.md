# PatrimoineOS — API

API REST et temps réel de **PatrimoineOS**, l'application de gestion locative
pour propriétaires particuliers et locataires. Elle sert le site web et
l'application mobile.

| Dépôt | Rôle |
| --- | --- |
| **patrimoine-os-api** (ce dépôt) | API NestJS, base PostgreSQL, e-mails, WebSocket |
| [patrimoine-os-web](https://github.com/LucasRatiaray/patrimoine-os-web) | site web React (propriétaires, locataires, candidats, administrateurs) |
| [patrimoine-os-mobile](https://github.com/LucasRatiaray/patrimoine-os-mobile) | application Android / iOS de l'espace locataire |
| [patrimoine-os-e2e](https://github.com/Nasraoui1/patrimoine-os-e2e) | tests de bout en bout (Playwright) |

**Pour lancer tout le projet en local**, suivre d'abord ce dépôt (l'API et sa
base), puis le [README du site web](https://github.com/LucasRatiaray/patrimoine-os-web#readme).

## Sommaire

- [Architecture](#architecture)
- [Prérequis](#prérequis)
- [Démarrage en local](#démarrage-en-local)
- [Comptes de démonstration](#comptes-de-démonstration)
- [Variables d'environnement](#variables-denvironnement)
- [Commandes](#commandes)
- [Base de données et migrations](#base-de-données-et-migrations)
- [Tests et qualité](#tests-et-qualité)
- [Dépannage](#dépannage)
- [Production](#production)

## Architecture

```
  Site web (React, :5173)        App mobile (Expo)
            │  REST + cookies          │  REST + jeton Bearer
            │  WebSocket /chat         │  WebSocket /chat
            ▼                          ▼
  ┌──────────────────────────────────────────────┐
  │  API NestJS  (:3000, préfixe /api/v1)        │
  │  auth · biens · locataires · baux · loyers   │
  │  incidents · candidatures · messagerie       │
  │  notifications · admin · RGPD                │
  └───┬───────────────┬──────────────┬───────────┘
      ▼               ▼              ▼
  PostgreSQL 18    SMTP (Mailpit   Fichiers déposés
  (TypeORM)        en local)       (storage/uploads)
```

**Technologies** : NestJS 11, TypeScript, TypeORM et PostgreSQL 18, Socket.IO
(messagerie temps réel), Zod (validation de la configuration), class-validator
(validation des requêtes), argon2 (mots de passe), JWT + refresh token en
cookie httpOnly, Pino (logs JSON), Swagger, Jest.

### Organisation du code

```
src/
  main.ts               démarrage : sécurité (helmet, CORS), validation, Swagger
  app.module.ts         assemblage des modules, limites de débit
  core/                 briques techniques partagées
    config/             validation des variables d'environnement, Swagger
    database/           connexion, migrations, données de démonstration (seed.ts)
    filters/            format unique des erreurs (+ envoi à Sentry si configuré)
    health/ metrics/    /health (Terminus) et /metrics (Prometheus)
    logger/ mail/       logs structurés, envoi d'e-mails
    storage/            fichiers déposés
    websocket/          adaptateur Socket.IO (CORS)
  modules/              une fonctionnalité par module
    auth/               inscription, connexion, 2FA, lien magique, Google
    properties/ tenants/ leases/ rents/   gestion locative
    incidents/ applications/ chat/        incidents, candidatures, messagerie
    notifications/ dashboard/ tenant-portal/ admin/ privacy/ users/
  shared/               décorateurs (@Public, @Roles), validation, dates, SQL
```

Chaque module suit le même découpage :

| Dossier | Rôle |
| --- | --- |
| `controllers/` | routes HTTP : lit la requête, appelle un cas d'usage, renvoie la réponse |
| `dto/` | formes des requêtes et réponses, validées et documentées dans Swagger |
| `use-cases/` | règles métier (un cas d'usage = une action utilisateur) |
| `services/` | accès aux données et opérations réutilisables |
| `entities/` | tables de la base (TypeORM) |

## Prérequis

| Outil | Version | Pour quoi |
| --- | --- | --- |
| [Node.js](https://nodejs.org) | 22 LTS ou plus récent | exécuter l'API |
| npm | fourni avec Node.js | dépendances |
| [Docker Desktop](https://www.docker.com/products/docker-desktop/) | récent | PostgreSQL et Mailpit en conteneurs |
| Git | récent | cloner le dépôt |

Ports utilisés en local : **3000** (API), **5432** (PostgreSQL), **1026**
(SMTP de Mailpit), **8026** (interface de Mailpit). Ils doivent être libres.

## Démarrage en local

```bash
# 1. Récupérer le code
git clone https://github.com/LucasRatiaray/patrimoine-os-api.git
cd patrimoine-os-api
git checkout develop          # branche d'intégration

# 2. Installer les dépendances
npm install

# 3. Créer la configuration locale
cp .env.example .env.dev
```

Ouvrir `.env.dev` et renseigner **`JWT_ACCESS_SECRET`** (seule valeur
obligatoire à remplir), par exemple avec :

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64'))"
```

```bash
# 4. Démarrer PostgreSQL et Mailpit (Docker)
npm run db:up

# 5. Créer les tables
npm run migration:run

# 6. (Recommandé) Charger les données de démonstration
#    Le mot de passe choisi sera celui de tous les comptes de démo.
SEED_PASSWORD='Demo-Patrimoine-2026!' npm run seed

# 7. Lancer l'API (rechargement automatique à chaque modification)
npm run start:dev
```

Sous PowerShell, l'étape 6 s'écrit :

```powershell
$env:SEED_PASSWORD='Demo-Patrimoine-2026!'; npm run seed
```

L'API est prête quand le journal affiche les routes. Vérifications :

| Adresse | Attendu |
| --- | --- |
| http://localhost:3000/api/v1/health | `{"status":"ok", …}` (API et base joignables) |
| http://localhost:3000/api/docs | documentation interactive Swagger (hors production) |
| http://localhost:8026 | Mailpit : tous les e-mails envoyés par l'API (vérification de compte, lien magique, réinitialisation…) |

Il reste à lancer le site web : voir le
[README de patrimoine-os-web](https://github.com/LucasRatiaray/patrimoine-os-web#readme).

## Comptes de démonstration

`npm run seed` crée un jeu de données réaliste. Tous les comptes ont le mot de
passe passé dans `SEED_PASSWORD` (12 caractères minimum, avec majuscule,
minuscule, chiffre et symbole) et une adresse e-mail déjà vérifiée.

| Compte | Rôle | Contenu |
| --- | --- | --- |
| `admin@patrimoine-os.example` | administrateur | tableau de bord de la plateforme, gestion des comptes |
| `proprietaire@patrimoine-os.example` | propriétaire (Camille Laurent) | 4 biens (2 loués, 1 vacant publié, 1 en travaux), 2 baux, loyers dont 1 en retard, 1 incident, 1 candidature |
| `chloe.bernard@patrimoine-os.example` | locataire | bail en cours, loyers payés, incident de plomberie |
| `lucas.martin@patrimoine-os.example` | locataire | bail en cours, dernier loyer en retard |
| `candidat@patrimoine-os.example` | candidat (Inès Moreau) | candidature en attente sur la maison vacante |

Le seed est idempotent : relancé, il ne crée rien si les comptes existent déjà.
Pour repartir de zéro : `npm run db:reset`, puis les étapes 4 à 6.

## Variables d'environnement

L'API lit `.env.dev` (les migrations et le seed aussi). Toutes les valeurs sont
validées au démarrage par `src/core/config/env.config.ts` : une variable
manquante ou invalide arrête l'API avec la liste des erreurs.
[`.env.example`](.env.example) contient des valeurs prêtes pour le
développement.

| Variable | Obligatoire | Valeur locale | Rôle |
| --- | --- | --- | --- |
| `NODE_ENV` | oui | `development` | `development`, `production` ou `test` |
| `PORT` / `HOST` | oui | `3000` / `0.0.0.0` | adresse d'écoute |
| `LOG_LEVEL` | oui | `debug` | niveau des logs (`fatal` … `trace`) |
| `CORS_ORIGIN` | oui | `http://localhost:5173,http://localhost:8081` | origines autorisées (site web, aperçu web du mobile), séparées par des virgules |
| `FRONTEND_URL` | non | `http://localhost:5173` | adresse du site dans les liens des e-mails |
| `DB_HOST` / `DB_PORT` | oui | `localhost` / `5432` | PostgreSQL |
| `DB_USER` / `DB_PASSWORD` / `DB_NAME` | oui | `postgres` / `postgres` / `patrimoine_os` | identifiants, aussi utilisés pour créer le conteneur |
| `DB_LOGGING` | oui | `false` | `true` affiche les requêtes SQL |
| `JWT_ACCESS_SECRET` | oui | *à générer* | signature des jetons, 32 caractères minimum |
| `JWT_ACCESS_TTL` | oui | `15m` | durée du jeton d'accès (`s`, `m`, `h`, `d`) |
| `REFRESH_TOKEN_TTL_DAYS` | oui | `7` | durée de la session (1 à 90 jours) |
| `SMTP_HOST` / `SMTP_PORT` | non | `localhost` / `1026` | serveur d'envoi (Mailpit en local) |
| `SMTP_USER` / `SMTP_PASSWORD` | non | vide | authentification SMTP (production) |
| `MAIL_FROM` | non | `PatrimoineOS <no-reply@patrimoine-os.fr>` | expéditeur des e-mails |
| `CONTACT_EMAIL` | non | `contact@example.com` | boîte qui reçoit les messages du formulaire de contact ; sans elle, le formulaire répond 503 |
| `UPLOAD_DIR` | non | `storage/uploads` | dossier des fichiers déposés |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` / `GOOGLE_REDIRECT_URI` | non | vides | connexion Google, désactivée si l'un manque (voir ci-dessous) |
| `METRICS_TOKEN` | non | vide | jeton Bearer de `/api/v1/metrics` ; sans lui : ouvert en dev, 404 en production |
| `EXPO_ACCESS_TOKEN` | non | vide | notifications push renforcées (projet Expo) |
| `TRUST_PROXY` | non | `0` | nombre de proxys devant l'API (1 derrière Traefik) |
| `DB_RUN_MIGRATIONS` | non | `false` | `true` applique les migrations au démarrage (image Docker) |
| `SENTRY_DSN` / `SENTRY_ENVIRONMENT` | non | vide / `development` | signalement des erreurs vers Sentry ou GlitchTip |

**Connexion Google (facultative).** Dans Google Cloud Console : créer un client
OAuth de type *Application Web* avec l'URI de redirection
`http://localhost:3000/api/v1/auth/google/callback`, ajouter son adresse Gmail
dans les *utilisateurs de test*, puis renseigner les trois variables `GOOGLE_*`
et relancer l'API. Sans elles, le bouton « Continuer avec Google » est masqué
et tout le reste fonctionne.

## Commandes

| Commande | Rôle |
| --- | --- |
| `npm run start:dev` | API avec rechargement automatique |
| `npm run build` puis `npm run start:prod` | version compilée (`dist/`) |
| `npm run db:up` / `db:down` | démarre / arrête PostgreSQL et Mailpit |
| `npm run db:reset` | arrête et **efface** la base locale |
| `npm run migration:run` | applique les migrations en attente |
| `npm run migration:revert` | annule la dernière migration |
| `npm run migration:generate -- src/core/database/migrations/NomDeLaMigration` | génère une migration à partir des entités modifiées |
| `npm run seed` | données de démonstration (avec `SEED_PASSWORD`) |
| `npm test` / `npm run test:cov` | tests unitaires / avec couverture (`coverage/`) |
| `npm run lint` / `npm run typecheck` | ESLint (avec correction) / vérification TypeScript |
| `npm run format` | Prettier |
| `npm run monitoring:up` | Prometheus, Grafana et Uptime Kuma en local (voir [monitoring/README.md](monitoring/README.md)) |

## Base de données et migrations

Le schéma est géré **uniquement par migrations** (`synchronize` désactivé) :
`src/core/database/migrations/`. Après une modification d'entité, générer une
migration, la relire, puis l'appliquer avec `npm run migration:run`. Les données
du conteneur sont conservées dans le volume Docker `postgres_data` entre deux
redémarrages.

## Tests et qualité

- **Tests unitaires** (Jest) à côté du code (`*.spec.ts`) : cas d'usage, gardes,
  validation, filtres. Les tests de bout en bout (API et navigateur) sont dans
  [patrimoine-os-e2e](https://github.com/Nasraoui1/patrimoine-os-e2e).
- **Avant chaque commit** (Husky + lint-staged) : ESLint et Prettier sur les
  fichiers modifiés. **Avant chaque push** : vérification TypeScript et tests.
- **CI** (GitHub Actions, `.github/workflows/ci.yml`) : lint, typage, tests,
  build, puis publication de l'image Docker.

## Dépannage

| Symptôme | Cause et solution |
| --- | --- |
| `Invalid environment configuration: … JWT_ACCESS_SECRET` | secret absent ou trop court : en générer un (voir l'étape 3) |
| `ECONNREFUSED 127.0.0.1:5432` | la base n'est pas démarrée : `npm run db:up`, puis `npm run db:ps` doit afficher `healthy` |
| `password authentication failed` | le conteneur a été créé avec d'autres identifiants : `npm run db:reset` (efface la base), puis `npm run db:up` |
| `port is already allocated` (5432) | un PostgreSQL local occupe le port : l'arrêter, ou changer `DB_PORT` dans `.env.dev` (le conteneur suit) |
| Le site affiche « Serveur injoignable » | API arrêtée, ou origine du site absente de `CORS_ORIGIN` (relancer l'API après modification) |
| Pas d'e-mail de vérification | les e-mails ne partent pas en local : les lire sur http://localhost:8026 |
| `429 Too Many Requests` | limites de débit (ex. 5 connexions par minute) : patienter une minute |

## Production

Le `Dockerfile` construit une image de production (utilisateur non root,
healthcheck sur `/api/v1/health`). En production, définir `NODE_ENV=production`,
`DB_RUN_MIGRATIONS=true` (migrations au démarrage), `TRUST_PROXY=1` derrière un
reverse proxy, les identifiants SMTP réels et l'URI de redirection Google du
domaine public. Swagger est désactivé et `/metrics` n'est accessible qu'avec
`METRICS_TOKEN`.

- **Déploiement** : à chaque push sur `main`, Dokploy reconstruit l'image à
  partir du `Dockerfile` et remplace le conteneur. Il n'y a pas d'étape
  manuelle.
- **Base de données** : PostgreSQL 17, gérée comme un service Dokploy du même
  projet. Elle n'est pas exposée sur Internet et n'est joignable que par le
  réseau interne.
- **Fichiers envoyés** : volume Docker `patrimoine-os-uploads`, monté sur
  `/app/storage/uploads`.
- **Configuration** : les variables d'environnement, secrets compris, sont
  saisies dans Dokploy (onglet Environment de l'application). Elles ne sont
  jamais dans le dépôt. La liste complète est validée au démarrage par
  `src/core/config/env.config.ts`, et `.env.example` en donne un modèle.
- **Sauvegardes** : sauvegardes 3-2-1 de la base et des fichiers envoyés, et
  procédures de restauration, dans [docs/sauvegardes.md](docs/sauvegardes.md).
- **Sécurité du serveur** : pare-feu, SSH, exposition des services et HTTPS,
  dans [docs/securite-infrastructure.md](docs/securite-infrastructure.md).
- **Observabilité** : disponibilité (Uptime Kuma), erreurs (Sentry) et
  mesure d'audience (Umami), dans [docs/observabilite.md](docs/observabilite.md).

Variables propres à la production :

| Variable | Rôle |
| --- | --- |
| `DB_RUN_MIGRATIONS=true` | applique les migrations au démarrage |
| `TRUST_PROXY=1` | adresse réelle du client derrière Traefik (limites de débit) |
| `SMTP_*`, `MAIL_FROM` | envoi des e-mails (vérification, liens magiques, réinitialisation) |
| `CONTACT_EMAIL` | boîte lue par l'équipe, qui reçoit les messages du formulaire de contact |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` | connexion Google (désactivée si l'une manque) |
| `SENTRY_DSN` | signalement des erreurs vers Sentry (désactivé si vide) |

### Intégration continue

La CI GitHub (`.github/workflows/ci.yml`) lance le lint, le formatage, le
typecheck, les tests et le build à chaque push et à chaque pull request sur
`main` et `develop`. Sur `develop`, elle publie aussi une image multi-arch
(amd64 et arm64) sur GHCR : `ghcr.io/lucasratiaray/patrimoine-os-api`. Cette
image n'est pas celle qui tourne en production, puisque Dokploy construit la
sienne. Le job `deploy` (SSH) reste désactivé (`DEPLOY_ENABLED`), car le
déploiement passe par Dokploy.

Le dépôt [patrimoine-os-infra](https://github.com/Nasraoui1/patrimoine-os-infra)
contient l'infrastructure as code du projet.

### Données de démonstration en production

Le seed (voir « Comptes de démonstration ») se lance depuis le serveur, dans
le conteneur de l'API :

```bash
docker exec -e SEED_PASSWORD='…' "$(docker ps -q -f name=patrimoine-os-api | head -n1)" \
  node dist/core/database/seed.js
```
