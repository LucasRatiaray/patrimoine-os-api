# Politique de sauvegarde et de restauration

Ce document décrit comment les données de production de PatrimoineOS sont
sauvegardées, où elles sont stockées, et comment les restaurer. Il répond à
l'exigence « Politique de recouvrement » du sujet : sauvegarde 3-2-1 du
contenu des bases de données et des fichiers non générés.

## Périmètre

| Donnée | Emplacement en production | Sauvegardée |
| --- | --- | --- |
| Base PostgreSQL 17 `patrimoine_os` (utilisateurs, biens, baux, loyers, incidents, candidatures…) | service Dokploy `patrimoine-os-db` | oui |
| Fichiers envoyés par les utilisateurs (photos, pièces jointes, justificatifs) | volume Docker `patrimoine-os-uploads`, monté sur `/app/storage/uploads` dans l'API | oui |
| Code, images Docker, fichiers générés (PDF de quittances, bundle web) | dépôts Git, registre GHCR, régénérés à la demande | non : ils se reconstruisent |

## Stratégie 3-2-1

| Exigence du sujet | Mise en œuvre |
| --- | --- |
| **3 copies** des données | 1. les données en service sur le VPS ; 2. Cloudflare R2 ; 3. Backblaze B2 |
| **2 supports différents** | le disque du VPS (stockage bloc) et le stockage objet compatible S3 |
| **1 copie externe** | R2 et B2 sont deux fournisseurs indépendants l'un de l'autre et de l'hébergeur du VPS |

Les deux destinations externes sont dans l'Union européenne : la juridiction
EU pour R2, la région `eu-central-003` pour B2. Les données personnelles
des utilisateurs ne quittent donc pas l'UE.

## Planification et rétention

Les sauvegardes sont planifiées dans Dokploy (onglet **Backups** de la base,
onglet **Volume Backups** de l'API). Les heures sont en UTC.

| Sauvegarde | Destination | Horaire (cron) | Préfixe | Rétention |
| --- | --- | --- | --- | --- |
| Base `patrimoine_os` | `r2-backups` | `0 3 * * *` (03:00) | `postgres/` | 14 dernières |
| Base `patrimoine_os` | `b2-backups` | `30 3 * * *` (03:30) | `postgres/` | 14 dernières |
| Volume `patrimoine-os-uploads` | `r2-backups` | `15 3 * * *` (03:15) | `uploads/` | 14 dernières |
| Volume `patrimoine-os-uploads` | `b2-backups` | `45 3 * * *` (03:45) | `uploads/` | 14 dernières |

- **Fréquence** : une sauvegarde par jour et par destination. En cas de
  sinistre, on perd au plus 24 heures de données (RPO).
- **Rétention** : Dokploy garde les 14 sauvegardes les plus récentes de
  chaque planification et supprime les plus anciennes. On peut donc revenir
  jusqu'à deux semaines en arrière, par exemple après une suppression par
  erreur remarquée tardivement.
- **Décalage des horaires** : chaque planification lance son propre dump. Les
  décaler évite de charger le VPS avec plusieurs dumps en même temps, et
  qu'un incident ponctuel (redéploiement, redémarrage) fasse échouer toutes
  les sauvegardes d'une même nuit.
- **Format** : la base est exportée avec `pg_dump` en format custom, sans
  propriétaires ni droits (`--no-owner --no-acl`), puis compressée en gzip.
  Le fichier est nommé d'après sa date, par exemple
  `postgres/2026-12-14T14-41-24-551Z.sql.gz`. Le volume est archivé tel quel,
  sans arrêter l'API : les fichiers envoyés ne sont jamais modifiés après
  coup, donc la copie reste cohérente.

## Sécurité

- **Buckets privés**, accessibles uniquement par clé.
- **Une clé par fournisseur, limitée à son seul bucket**, en lecture et
  écriture. Une clé compromise ne donne accès à rien d'autre sur le compte.
- **Les clés ne sont jamais dans un dépôt Git.** Elles se trouvent uniquement
  dans la configuration des destinations Dokploy et dans le gestionnaire de
  mots de passe de l'équipe.
- **Chiffrement** : en transit par TLS. Au repos, R2 chiffre toujours les
  données stockées, et le chiffrement par défaut est activé sur le bucket B2.
- **En cas de fuite d'une clé**, par exemple dans un journal ou une capture
  d'écran :
  1. créer une nouvelle clé avec la même portée ;
  2. la renseigner dans la destination Dokploy et cliquer sur
     **Test Connection** ;
  3. supprimer l'ancienne clé chez le fournisseur.

  Les journaux d'erreur de Dokploy affichent la commande complète, clés
  comprises. Il faut donc les masquer avant de les partager.

## Procédures de restauration

> ⚠️ Le bouton **Restore Backup** écrase la base du service depuis lequel il
> est ouvert. Avant de cliquer, vérifier le nom du service en haut de la page.

### Tester une sauvegarde de la base, sans toucher à la production

1. Dans le projet Dokploy, créer un service PostgreSQL temporaire :
   `restore-test`, image `postgres:17`, base `patrimoine_os`, utilisateur
   `patrimoine`, sans port externe. Le déployer et attendre qu'il soit
   démarré.
2. Dans ce service, ouvrir **Backups → Restore Backup**. Choisir la
   destination, puis le fichier `…/postgres/<date>.sql.gz`, et indiquer
   `patrimoine_os` comme nom de base.
3. Sur le serveur, comparer la base restaurée avec la production :

   ```bash
   for svc in <service-restore-test> <service-prod>; do
     echo "=== $svc ==="
     docker exec -i "$(docker ps -q -f "label=com.docker.swarm.service.name=$svc" | head -n1)" \
       psql -U patrimoine -d patrimoine_os -c "select (select count(*) from information_schema.tables where table_schema='public') as tables, (select count(*) from users) as users, (select max(timestamp) from migrations) as derniere_migration;"
   done
   ```

4. Supprimer le service `restore-test`. Dokploy laisse son volume de données
   derrière lui, et ce volume contient une copie complète de la base : le
   supprimer aussi sur le serveur, puis vérifier qu'il ne reste rien.

   ```bash
   docker volume ls | grep -i restore
   docker volume rm <nom-du-volume>
   ```

### Restaurer la base de production

1. Arrêter l'API dans Dokploy, pour qu'aucune écriture n'ait lieu pendant
   la restauration.
2. Ouvrir le service `patrimoine-os-db`, puis **Backups → Restore Backup**,
   et choisir le dump voulu. La restauration supprime puis recrée les
   objets de la base (`pg_restore --clean --if-exists`).
3. Redémarrer l'API. Les migrations éventuellement plus récentes que le
   dump s'appliquent au démarrage (`DB_RUN_MIGRATIONS=true`).
4. Vérifier `GET /health` et la connexion à l'application.

### Restaurer les fichiers envoyés

Dokploy ne restaure un volume que sous un nom **qui n'existe pas encore**,
ce qui protège le volume en service.

1. Dans l'API, ouvrir **Volume Backups**, puis restaurer l'archive voulue
   vers un nouveau volume, par exemple `uploads-restore`.
2. Comparer le nouveau volume avec celui en service :

   ```bash
   for v in patrimoine-os-uploads uploads-restore; do
     echo "=== $v ==="
     docker run --rm -v "$v":/data:ro alpine sh -c 'find /data -type f | wc -l; du -sh /data'
   done
   ```

3. Pour remettre réellement les fichiers en production, copier le contenu du
   volume restauré dans le volume en service, puis supprimer le volume
   temporaire :

   ```bash
   docker run --rm -v uploads-restore:/from:ro -v patrimoine-os-uploads:/to alpine sh -c 'cp -a /from/. /to/'
   docker volume rm uploads-restore
   ```

### Si Dokploy ou le VPS sont perdus

Les sauvegardes ne dépendent pas de Dokploy : ce sont des fichiers standards
dans des buckets S3. Depuis n'importe quelle machine équipée de `rclone`,
de Docker et des clés (gardées dans le gestionnaire de mots de passe), on
peut tout réinstaller.

1. Réinstaller le serveur, puis Dokploy, et recréer les services (voir le
   README et le dépôt infra).
2. Restaurer la base, soit avec la procédure Dokploy ci-dessus, soit à la
   main :

   ```bash
   rclone cat --s3-provider=Cloudflare --s3-endpoint="$R2_ENDPOINT" \
     --s3-access-key-id="$R2_KEY_ID" --s3-secret-access-key="$R2_SECRET" \
     ":s3:patrimoine-os-backups/<chemin>/postgres/<date>.sql.gz" \
     | gunzip \
     | docker exec -i <conteneur-postgres> pg_restore -U patrimoine -d patrimoine_os --no-owner --clean --if-exists
   ```

3. Restaurer les fichiers envoyés avec la procédure ci-dessus.

Pour B2, la commande est la même avec `--s3-provider=Other`, l'endpoint
`https://s3.eu-central-003.backblazeb2.com` et le nom du bucket B2.

## Tests réalisés

| Date | Test | Résultat |
| --- | --- | --- |
| 14/12/2026 | Sauvegardes manuelles de la base et du volume vers R2 et B2 | ✅ fichiers présents dans les deux buckets |
| 14/12/2026 | Restauration de la base depuis **R2** dans un service temporaire | ✅ 19 tables, même nombre d'utilisateurs, même dernière migration (`1794220000000`) qu'en production |
| 14/12/2026 | Restauration de la base depuis **B2** dans un service temporaire | ✅ résultats identiques à la production |
| 14/12/2026 | Restauration du volume d'uploads sous un nouveau nom | ✅ mécanisme validé, mais le volume de production était encore vide (0 fichier) |

Un test de restauration est à refaire **chaque mois**, et après tout
changement de l'infrastructure (version de PostgreSQL, destinations,
clés), en ajoutant une ligne à ce tableau.

## Limites connues et améliorations prévues

- **Pas d'alerte en cas d'échec.** Une sauvegarde qui échoue ne prévient
  personne pour l'instant. À faire : activer les notifications Dokploy
  (Settings → Notifications, événement « Database Backup ») vers l'e-mail ou
  le canal de l'équipe.
- **Restauration des uploads à revalider avec un vrai fichier**, dès que des
  fichiers existent en production.
- **Les copies ne sont pas strictement identiques** : elles sont prises à 30
  minutes d'écart. Si une lecture stricte de « 3 sauvegardes identiques »
  l'exige, on peut aligner les horaires, ou ajouter un dump local quotidien
  sur le disque du VPS en plus des deux copies externes.
- **La configuration de Dokploy elle-même** (services, variables) n'est pas
  sauvegardée. Elle peut l'être depuis **Web Server → Backups** vers
  `r2-backups`.
