# Sécurité de l'infrastructure

Ce document décrit comment le serveur de production de PatrimoineOS est
protégé : pare-feu, accès SSH, exposition des services, HTTPS et mises à
jour. Il répond aux exigences « Pare-feu (avec protection des ports
non-utilisés) » et « Nom de domaine public avec certificat SSL » du sujet.
Les sauvegardes sont décrites dans [sauvegardes.md](sauvegardes.md).

## Vue d'ensemble

```
Internet
   │
   ├── web.lucasratiaray.fr ──► Cloudflare (proxy) ──┐
   │                                                  ▼
   └── api.lucasratiaray.fr ───────────────────► VPS : pare-feu ufw (80, 443, SSH)
                                                      │
                                                      ▼
                                                 Traefik (80/443)
                                                      │  réseau Docker interne
                                     ┌────────────────┼────────────────┐
                                     ▼                ▼                ▼
                                web (8080)       API (3000)      Dokploy (UI)
                                                      │
                                                      ▼
                                              PostgreSQL 17 (5432)
```

- Un VPS Linux, sur lequel Dokploy orchestre les conteneurs avec Docker
  Swarm (un seul nœud).
- **Traefik est le seul point d'entrée** : il termine le HTTPS et transmet
  chaque requête au bon service par le réseau interne Docker.
- Aucun autre service n'est publié sur l'interface publique : ni l'API, ni
  le web, ni les bases PostgreSQL, ni l'interface d'administration de
  Dokploy.

## Pare-feu

Le pare-feu `ufw` est actif, pour IPv4 et IPv6, avec la politique suivante :

| Règle | Valeur |
| --- | --- |
| Trafic entrant par défaut | **refusé** |
| Trafic sortant par défaut | autorisé |
| Trafic routé par défaut | refusé |
| Ports ouverts | SSH (port non standard), 80/tcp, 443/tcp |
| Journalisation | activée (niveau bas) |

Tous les autres ports sont fermés, y compris :
- ceux de Docker Swarm (2377/tcp, 7946/tcp et udp, 4789/udp), qui
  écoutent sur le serveur mais sont bloqués par `ufw` ;
- ceux des services internes (3000, 5432, 8080), qui ne sont pas publiés.

**Docker et ufw.** Docker écrit ses propres règles `iptables` pour les ports
qu'il publie, et ces ports échappent donc à `ufw`. C'est pourquoi aucun
conteneur ne publie de port, à l'exception de Traefik (80 et 443, plus
443/udp pour HTTP/3). Les services n'exposent leurs ports que sur le réseau
interne Docker. Un service annexe hébergé sur le même serveur n'est lié
qu'à `127.0.0.1`, donc accessible uniquement depuis le serveur lui-même.

### Vérification

Depuis l'extérieur, le 14/12/2026, un test de connexion TCP sur 47 ports
courants (dont 22, 2375-2377, 3000, 5432, 6379, 8080, 9090) : **seuls 80
et 443 répondent**.

Depuis le serveur, ces commandes permettent de vérifier la configuration :

```bash
sudo ufw status verbose                                   # règles du pare-feu
sudo ss -tulpn | grep -v '127.0.0.1\|::1'                 # ports en écoute
docker ps --format '{{.Names}}\t{{.Ports}}'               # ports des conteneurs
docker service ls --format '{{.Name}}\t{{.Ports}}'        # ports publiés par Swarm
```

## Accès SSH

Réglages actifs (`sshd -T`) :

| Réglage | Valeur | Effet |
| --- | --- | --- |
| `Port` | port non standard | évite l'essentiel des scans automatiques du port 22 |
| `PermitRootLogin` | `no` | pas de connexion directe en root |
| `PasswordAuthentication` | `no` | mot de passe refusé |
| `KbdInteractiveAuthentication` | `no` | idem pour l'authentification interactive |
| `PubkeyAuthentication` | `yes` | connexion par clé uniquement |
| `MaxAuthTries` | `3` | trois essais par connexion |
| `AllowUsers` | un seul utilisateur | aucun autre compte ne peut se connecter |

**fail2ban** est actif : il bannit temporairement les adresses qui
multiplient les échecs.

## HTTPS et nom de domaine

- **API** (`api.lucasratiaray.fr`) : certificat **Let's Encrypt**, obtenu et
  renouvelé automatiquement par Traefik. Le DNS pointe directement sur le
  VPS (Cloudflare en mode « DNS only »).
- **Web** (`web.lucasratiaray.fr`) : derrière le proxy **Cloudflare**, qui
  présente un certificat Google Trust Services et masque l'adresse du
  serveur. Entre Cloudflare et le VPS, la connexion est aussi chiffrée et le
  certificat du serveur est vérifié (mode SSL « Full (strict) »).
- Le HTTP (port 80) ne sert qu'à rediriger vers HTTPS et à valider les
  certificats.
- **En-têtes de sécurité** :
  - le web (nginx) envoie `Content-Security-Policy`,
    `Strict-Transport-Security` et `X-Frame-Options` ;
  - l'API utilise `helmet`.

## Mises à jour

`unattended-upgrades` est actif : les mises à jour de sécurité du système
s'installent automatiquement. Les images applicatives sont reconstruites à
chaque déploiement. Les dépendances npm sont auditées (`npm audit`), et
corrigées quand une faille touche la production.

## Secrets

Les secrets (base de données, JWT, SMTP, Google OAuth, clés des
sauvegardes) se trouvent uniquement dans la configuration Dokploy et dans
le gestionnaire de mots de passe de l'équipe. Ils ne sont jamais dans un
dépôt Git.

## Sécurité applicative (rappel)

Les exigences du sujet sur l'authentification sont traitées dans l'API :

| Exigence | Mise en œuvre |
| --- | --- |
| Mot de passe fort (12 caractères, lettres, chiffres, symboles) | validation à l'inscription et à la réinitialisation (`src/shared/validation/is-strong-password.decorator.ts`) |
| Renouvellement du mot de passe tous les 60 jours | connexion refusée avec `PASSWORD_EXPIRED` au-delà de 60 jours (`src/modules/users/entities/user.entity.ts`) |
| Blocage après de nombreux échecs de connexion | compte verrouillé 15 minutes après 5 mots de passe faux (`src/modules/auth/use-cases/login.use-case.ts`), même règle pour les codes 2FA (`src/modules/auth/services/two-factor-attempts.service.ts`) |
| Limitation globale du débit | 100 requêtes par minute et par adresse IP (`@nestjs/throttler`) |
| Hachage des mots de passe | argon2id |
