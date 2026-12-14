# PatrimoineOS - API

API REST de PatrimoineOS, application de gestion locative : biens, baux,
loyers, incidents, candidatures. NestJS, TypeORM et PostgreSQL.

## Démarrage en local

```bash
npm install
cp .env.example .env.dev   # puis compléter les valeurs
npm run db:up              # PostgreSQL + Mailpit (docker-compose.dev.yml)
npm run migration:run
npm run start:dev
```

L'API répond sur `/api/v1`, la documentation Swagger est sur `/api/docs`.

## Tests et qualité

```bash
npm run test        # tests unitaires
npm run test:e2e    # tests de bout en bout
npm run test:cov    # couverture
npm run lint
npm run typecheck
```

## Production

L'API est déployée avec [Dokploy](https://dokploy.com) sur un VPS, derrière
Traefik qui gère le HTTPS : <https://api.lucasratiaray.fr/api/v1>.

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
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` | connexion Google (désactivée si l'une manque) |
| `SENTRY_DSN` | signalement des erreurs vers GlitchTip (désactivé si vide) |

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

### Données de démonstration

Comptes `@patrimoine-os.example`, biens, baux, loyers dont un en retard,
incident, candidature :

```bash
# développement
SEED_PASSWORD='…12 caractères minimum…' npm run seed

# production, depuis le serveur
docker exec -e SEED_PASSWORD='…' "$(docker ps -q -f name=patrimoine-os-api | head -n1)" \
  node dist/core/database/seed.js
```
