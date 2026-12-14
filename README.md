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

L'image Docker (`Dockerfile`) est construite et publiée sur GHCR par la CI à
chaque push sur `develop`, puis déployée sur le serveur. Infrastructure,
variables et procédure : dépôt
[patrimoine-os-infra](https://github.com/Nasraoui1/patrimoine-os-infra).

| Variable | Rôle |
| --- | --- |
| `DB_RUN_MIGRATIONS=true` | applique les migrations au démarrage |
| `TRUST_PROXY=1` | adresse réelle du client derrière Traefik (limites de débit) |
| `SENTRY_DSN` | signalement des erreurs vers GlitchTip (désactivé si vide) |

Sauvegardes 3-2-1 de la base et des fichiers envoyés, et procédures de
restauration : [docs/sauvegardes.md](docs/sauvegardes.md).

Données de démonstration (comptes `@patrimoine-os.example`, biens, baux,
loyers dont un en retard, incident, candidature) :

```bash
SEED_PASSWORD='…12 caractères minimum…' npm run seed                      # développement
docker compose exec -e SEED_PASSWORD='…' api node dist/core/database/seed.js   # production
```
