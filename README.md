# Senzio

Messagerie temps réel pour les étudiants de l'ISEN : salons, fichiers, appels audio/vidéo (WebRTC),
connexion SSO Entra ID. Hébergée sur GCP selon une architecture **monolithe modulaire**
(voir [docs/architecture/](docs/architecture/)).

## Structure du monorepo

```
.
├── apps/
│   ├── frontend/          # Preact + Vite, servi par Nginx
│   └── backend/           # Node.js - Fastify + Socket.IO, monolithe modulaire
│       └── src/modules/   # salons, identité, fichiers, temps réel, appels
├── services/
│   └── worker-qos/        # Worker Python : qualité de service des appels
├── infra/
│   ├── terraform/         # Ressources GCP (VPC, VM, Cloud SQL, buckets, IAM…)
│   └── compose/
│       ├── vm-app/        # VM A : Traefik, frontend, backend, Cloud SQL Proxy, observabilité
│       └── vm-turn/       # VM B : coturn (relais média)
├── docs/                  # Architecture et documentation
├── docker-compose.yml     # Environnement de dev local (PostgreSQL + MinIO)
└── .github/               # CI, templates d'issues/PR, rulesets de branches
```

## Démarrage rapide

### Installer les outils et les dépendances

Depuis la racine du dépôt, exécuter le script dans un terminal. L’installation utilise Node.js 24 LTS et prépare un environnement Python 3.12 pour le worker QoS.

```bash
# Ubuntu, Arch Linux ou Ubuntu sous WSL 2
bash docs/environnementLocal/configurationEvtDev.cmd
```

```powershell
# Windows natif
.\docs\environnementLocal\configurationEvtDev.cmd
```

Ajouter `--sans-ia` pour installer uniquement les dépendances JavaScript et préparer les outils Docker. Après une interruption, relancer la même commande. Si plusieurs versions de Node sont installées, suivre les instructions du script pour sélectionner Node 24 dans le terminal de développement et vérifier avec `node --version`.

Docker et Compose sont vérifiés pendant l’installation. Sur Arch Linux, le script peut installer les paquets manquants avec `pacman`. Sur Ubuntu, suivre le [guide Docker Engine](https://docs.docker.com/engine/install/ubuntu/) et installer le plugin Compose. Sous Windows, installer [Docker Desktop](https://docs.docker.com/desktop/setup/install/windows-install/). Pour WSL 2, activer [son intégration pour la distribution utilisée](https://docs.docker.com/desktop/features/wsl/).

Sur Arch Linux, démarrer le moteur local avec `sudo systemctl start docker.service`, puis vérifier l’accès depuis le terminal de développement avec `docker info`. En cas de refus d’accès au socket, suivre la [procédure Docker pour utiliser le moteur depuis son compte](https://docs.docker.com/engine/install/linux-postinstall/#manage-docker-as-a-non-root-user), puis ouvrir une nouvelle session.

### Lancer l’environnement de développement

Démarrer Docker, puis démarrer les services depuis la racine du dépôt. Compose construit l’image de MinIO à partir de la version source épinglée dans son [Dockerfile](infra/compose/local/minio/Dockerfile).

```bash
# Services de dev (PostgreSQL + MinIO)
docker compose up -d --build
```

Ouvrir un terminal par application, depuis la racine du dépôt.

```bash
# Backend, http://localhost:3000/health
npm --prefix apps/backend run dev

# Frontend, http://localhost:5173
npm --prefix apps/frontend run dev
```

Pour tester le worker, ouvrir un terminal dans `services/worker-qos`, activer `.venv` et lancer `python -m pytest`. Le script crée `.venv` pendant l’installation du worker.

Pour lancer l’application en conteneurs, utiliser `docker compose --profile app up --build`. Le profil `app` utilise Node.js 24 pour compiler le frontend et pour compiler et exécuter le backend. La version de Node.js du terminal intervient uniquement pour les commandes npm lancées directement sur le poste.

### Réutiliser les données d’une installation locale précédente

Repérer le nom du projet précédent avec `docker compose ls -a` et les noms de ses volumes avec `docker volume ls`. Arrêter le projet précédent pour libérer les ports, en remplaçant `projet-precedent` par son nom.

```bash
docker compose -p projet-precedent --profile app stop
```

Créer `docker-compose.override.yml` à la racine. Remplacer les exemples ci-dessous par les noms des volumes et les identifiants déjà utilisés. PostgreSQL conserve le rôle et la base créés lors de l’initialisation du volume. Dans `DATABASE_URL`, encoder les caractères réservés du mot de passe pour une URL.

```yaml
services:
  postgres:
    environment:
      POSTGRES_USER: role_existant
      POSTGRES_PASSWORD: mot_de_passe_existant
      POSTGRES_DB: base_existante
  backend:
    environment:
      DATABASE_URL: postgres://role_existant:mot_de_passe_existant@postgres:5432/base_existante
  minio:
    environment:
      MINIO_ROOT_USER: compte_existant
      MINIO_ROOT_PASSWORD: mot_de_passe_minio_existant
volumes:
  pgdata:
    external: true
    name: projet-precedent_pgdata
  miniodata:
    external: true
    name: projet-precedent_miniodata
```

Démarrer ensuite `senzio-dev` avec `docker compose --profile app up -d --build`. Pour une installation neuve, la configuration par défaut crée les volumes `senzio-dev_pgdata` et `senzio-dev_miniodata`.

## Contribuer

Branches, règles de PR et conventions : voir [CONTRIBUTING.md](CONTRIBUTING.md).
