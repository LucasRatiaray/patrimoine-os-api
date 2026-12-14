# Observabilité

Ce document décrit comment l'état de PatrimoineOS est surveillé en
production : disponibilité, erreurs et fréquentation. Il répond aux
exigences « Monitoring », « Gestion des erreurs » et « Analytique » du sujet.
La sécurité du serveur est décrite dans
[securite-infrastructure.md](securite-infrastructure.md) et les sauvegardes
dans [sauvegardes.md](sauvegardes.md).

## Vue d'ensemble

| Question | Outil | Hébergement | Adresse |
|---|---|---|---|
| Le site et l'API sont-ils en ligne ? | Uptime Kuma | VPS (Dokploy) | https://status.lucasratiaray.fr |
| Quelque chose plante-t-il, où et pourquoi ? | Sentry | SaaS, région UE | sentry.io |
| Combien de visiteurs, sur quels écrans ? | Umami | VPS (Dokploy) | https://analytics.lucasratiaray.fr |

Les trois outils se complètent : si un bug empêche de télécharger une
quittance, Uptime Kuma reste au vert (le site répond) mais Sentry signale
l'erreur ; Umami ne sert pas à détecter des pannes, il mesure l'usage.

### Choix et budget mémoire

Le VPS dispose de 3,7 Go de RAM, dont environ 1 Go pour Dokploy, qui
construit aussi les images sur le serveur (un build demande 500 Mo à 1 Go le
temps de la compilation). Les outils ont donc été choisis pour leur légèreté :

| Outil | Mémoire mesurée | Écarté au profit de cet outil |
|---|---|---|
| Uptime Kuma (SQLite) | ≈ 130 à 220 Mo | - |
| Umami et sa base PostgreSQL | ≈ 355 Mo | Plausible, qui demande ClickHouse (1 Go et plus) |
| Sentry | 0 (hébergé par Sentry) | GlitchTip auto-hébergé (≈ 900 Mo avec Valkey) |

Après installation, il reste environ 1,6 Go de mémoire disponible, ce qui
laisse la marge nécessaire aux builds. Prometheus et Grafana (≈ 600 Mo) ne
sont pas déployés pour cette raison (voir « Limites »).

## Disponibilité : Uptime Kuma

Uptime Kuma est installé par le modèle Dokploy dans le projet
`patrimoine-os`, derrière Traefik, avec un certificat Let's Encrypt.

Sondes, toutes les 60 secondes, 2 nouvelles tentatives avant alerte, délai
de 10 secondes :

| Sonde | Adresse | Contrôle |
|---|---|---|
| API | `https://api.lucasratiaray.fr/api/v1/health` | réponse 200 contenant `"status":"ok"` |
| Web | `https://web.lucasratiaray.fr/healthz` | réponse 200 |

La sonde de l'API couvre aussi PostgreSQL : `/health` vérifie la connexion à
la base et la mémoire du processus, et renvoie une erreur si l'une échoue.

- **Alertes** : par e-mail, via le SMTP de Resend avec une clé dédiée à
  Uptime Kuma. Une alerte part quand une sonde tombe, une autre quand elle
  revient.
- **Page de statut publique** :
  https://status.lucasratiaray.fr/status/patrimoine-os, avec l'historique de
  disponibilité des deux services.
- **Compte administrateur** : mot de passe à conserver dans un gestionnaire
  de mots de passe.

## Erreurs : Sentry

Les erreurs du site et de l'API sont envoyées à Sentry (offre gratuite,
5 000 erreurs par mois), dans une organisation créée en **région UE** : les
données sont stockées en Allemagne (`ingest.de.sentry.io`).

| Projet Sentry | Application | Ce qui est envoyé |
|---|---|---|
| `patrimoine-os-api` | API NestJS (`@sentry/node`) | les erreurs 500 inattendues, captées par `AllExceptionsFilter` |
| `patrimoine-os-web` | site React (`@sentry/react`) | les erreurs JavaScript non gérées et celles captées par `ErrorBoundary` |

Les erreurs prévues (404, 400, 401, validation…) ne sont pas envoyées : ce
sont des réponses normales, pas des bugs.

**Retrouver l'erreur d'un utilisateur** : une réponse 500 de l'API contient
un `errorId`. Le même identifiant est ajouté comme tag à l'erreur dans Sentry
et écrit dans les journaux du conteneur. Il suffit de le rechercher dans
Sentry (`errorId:<valeur>`) pour retrouver la trace complète.

### Données envoyées

Le code n'envoie que ce qui sert à corriger le bug :

- **API** (`src/instrument.ts`, fonction `scrubEvent`) : les cookies, les
  en-têtes et le corps des requêtes sont supprimés avant l'envoi, ainsi que
  les paramètres d'URL (query string et fragment), y compris dans les
  breadcrumbs : ils peuvent porter un jeton (vérification d'e-mail,
  réinitialisation, code OAuth). Sentry les joint par défaut.
- **Web** (`src/services/monitoring.ts`) : l'URL est transmise sans query
  string ni fragment (liens de connexion et de réinitialisation), et aucune
  information sur l'utilisateur n'est jointe.
- **Côté Sentry** : « Prevent Storing of IP Addresses » est activé pour toute
  l'organisation. Le Data Scrubber, actif par défaut, masque en plus les
  mots de passe et numéros de carte qui figureraient dans une erreur.
- Le suivi des performances (Tracing, Profiling) et Session Replay sont
  désactivés (`tracesSampleRate: 0`) : ils enverraient beaucoup plus de
  données et consommeraient le quota.

La politique de confidentialité du site (onglet Confidentialité, section 4)
informe les utilisateurs de ce traitement.

### Configuration

| Où | Variable | Effet |
|---|---|---|
| Dokploy, API, onglet Environment | `SENTRY_DSN` | active l'envoi des erreurs de l'API (redéployer avec Deploy, pas Reload) |
| Dokploy, web, Build-time Arguments | `VITE_SENTRY_DSN` | intégré au site au moment du build |

Sans DSN, rien n'est envoyé : c'est le cas en développement et dans les
tests. Le DSN du web est visible dans le code du site, c'est normal ; pour
éviter qu'un autre site l'utilise, le projet `patrimoine-os-web` n'accepte
que les erreurs venant de `web.lucasratiaray.fr` (réglage « Allowed
Domains »).

**Alertes** : Sentry envoie un e-mail à la première apparition d'une nouvelle
erreur (règle d'alerte proposée à la création des projets).

## Fréquentation : Umami

Umami est un outil de mesure d'audience **sans cookie**, installé par le
modèle Dokploy dans le projet `patrimoine-os`, avec sa propre base
PostgreSQL. Les données restent sur le VPS.

- **Ce qui est mesuré** : une page vue à chaque changement d'onglet du site
  (le chemin envoyé est le nom de l'onglet), avec le référent, le navigateur, le système et
  le pays. Les statistiques sont agrégées et ne permettent pas d'identifier
  une personne.
- **Consentement** : le script n'est chargé qu'après l'accord de
  l'utilisateur dans le bandeau cookies (catégorie « Mesure d'audience »). Si
  l'accord est retiré, plus rien n'est envoyé. Le réglage « Ne pas suivre »
  du navigateur est aussi respecté (`data-do-not-track`).
- **Code** : `src/services/analyticsService.ts` dans le dépôt du web. Il
  désactive le suivi automatique d'Umami (`data-auto-track="false"`) et
  envoie lui-même les pages vues, car le site est une application d'une
  seule page. Il permet aussi d'envoyer des événements personnalisés
  (`analytics.trackEvent`).
- **Configuration**, dans les Build-time Arguments du web dans Dokploy :
  `VITE_UMAMI_SRC` (adresse du script, `https://analytics.lucasratiaray.fr/script.js`)
  et `VITE_UMAMI_WEBSITE_ID` (identifiant du site dans Umami, visible dans
  l'adresse de sa page : `/websites/<id>`).
- **Compte administrateur** : le compte par défaut `admin` / `umami` a été
  changé à l'installation ; mot de passe à conserver dans un gestionnaire
  de mots de passe.

## Content Security Policy

Le site n'a le droit de contacter que les domaines listés dans sa CSP. Elle
est générée au build par `render-nginx-conf.sh` (dépôt du web) à partir des
variables `VITE_*` : l'origine d'Umami est ajoutée à `script-src` et
`connect-src`, et l'adresse d'envoi de Sentry à `connect-src`. Changer de
domaine Umami ou de projet Sentry ne demande donc qu'un nouveau build, sans
modifier la configuration nginx.

## Vérifications du 14/12/2026

| Test | Résultat |
|---|---|
| Uptime Kuma : page de statut publique | 200, les deux sondes « up » |
| Uptime Kuma : e-mail de test | reçu |
| Umami : HTTPS et redirection HTTP | certificat Let's Encrypt valide, HTTP redirige vers HTTPS |
| Umami : connexion avec `admin` / `umami` | refusée (401) |
| Umami : visite après accord dans le bandeau | visible dans Realtime |
| Umami : page chargée sans accord | aucun script Umami dans la page |
| Sentry API : message de test envoyé depuis le conteneur | reçu dans `patrimoine-os-api` |
| Sentry web : erreur levée dans la console du navigateur | reçue dans `patrimoine-os-web` |
| CSP du site en production | autorise Umami et l'adresse d'envoi Sentry (région UE) |

Commande utilisée pour tester Sentry côté API, sur le VPS. Elle reprend la
configuration de l'API et n'affiche pas la valeur du DSN :

```bash
docker exec "$(docker ps -q -f name=patrimoine-os-api | head -n1)" node -e "require('/app/dist/instrument.js');const S=require('@sentry/node');console.log('DSN présent :',Boolean(process.env.SENTRY_DSN));S.captureMessage('Test Sentry API');S.flush(5000).then(ok=>console.log(ok?'envoyé':'échec'))"
```

Côté web, dans la console du navigateur sur le site :

```js
setTimeout(() => { throw new Error('Test Sentry web') })
```

Après un test, marquer l'erreur comme résolue (**Resolve**) dans Sentry.

## Limites et pistes

- **Bloqueurs de contenu** : les extensions comme uBlock Origin ou le
  bouclier de Brave bloquent souvent Sentry et Umami. Les erreurs et visites
  de ces utilisateurs ne remontent pas. Piste : faire passer les envois par
  le domaine du site (option `tunnel` de Sentry, relais nginx pour Umami).
- **Pas de métriques de performance** : l'API expose `/metrics` au format
  Prometheus, ainsi que `/health/detailed` (version de Node, mémoire,
  uptime). Les deux sont protégés par `METRICS_TOKEN` (404 en production
  tant que la variable n'est pas définie), mais Prometheus et Grafana ne
  sont pas déployés faute de mémoire sur le VPS. Seul `/health` est public,
  pour les sondes de disponibilité.
- **Uptime Kuma tourne sur le VPS qu'il surveille** : si le serveur tombe
  entièrement, aucune alerte ne part. Piste : une sonde externe gratuite
  (par exemple UptimeRobot) sur `/api/v1/health`.
- **Configuration non versionnée** : les sondes d'Uptime Kuma, les réglages
  de Sentry et le site Umami se configurent dans leurs interfaces. Ce
  document sert de référence pour les recréer.
