# Infrastructure de Senzio

[Schéma GCP et matrice des flux](../docs/architecture/senzio-architecture-gcp.drawio) · [Choix techniques](../docs/architecture/architecture-et-choix-techniques.md)

## Où intervient Terraform ?

Terraform lit les fichiers `.tf` et appelle les API Google Cloud pour créer ou modifier les ressources décrites. Le **provider Google** traduit une déclaration comme `google_compute_instance` en appels à Compute Engine. L’**état** associe les ressources du code aux ressources réelles. Au prochain `plan`, Terraform se sert de cet état et consulte GCP pour calculer les changements.

```mermaid
flowchart LR
    Dev["Poste de travail, puis GitHub Actions"] --> TF["Terraform"]
    TF --> State["État partagé dans le bucket GCS"]
    TF --> GCP["API GCP"]
    GCP --> Infra["VPC, VM, Cloud SQL, stockage, DNS et IAM"]
    Deploy["Déploiement"] -->|"SSH via IAP"| Compose["Docker Compose sur les VM"]
```

GitHub Actions vérifie le format et la validité des fichiers sur les PR. Pour mettre en service l’environnement, créer le bucket d’état puis suivre le [guide de livraison](LIVRAISON.md). Le workflow applique Terraform et déploie Compose via IAP après approbation. La section de provisionnement manuel documente le parcours depuis un poste d’équipe.

- `init` télécharge le provider et configure l’accès à l’état.
- `validate` vérifie la cohérence de la configuration à partir du schéma du provider.
- `plan` compare le code à l’infrastructure et affiche les changements prévus.
- `apply` exécute ces changements. Les ressources créées peuvent consommer le crédit GCP.

## Choix du ticket INFRA-02

| Composant | Configuration et raison |
|---|---|
| VPC | Réseau personnalisé `senzio-vpc` et sous-réseau `10.10.0.0/24` à Paris. Dans GCP, la plage d’adresses appartient au sous-réseau régional. |
| VM APP et TURN | APP `e2-standard-2` sur `10.10.0.10` reçoit le web. TURN `e2-medium` sur `10.10.0.20` relaie les appels. Les deux VM tournent sous Debian 12 à Paris (`europe-west9-a`). Leurs IPv4 publiques réservées permettent de garder des cibles DNS stables. |
| Cloud SQL | PostgreSQL 17, comme l’environnement local, en édition Enterprise avec le gabarit Google `db-f1-micro` à cœurs partagés. Une seule zone réduit le coût. Les sauvegardes et la restauration à un instant donné (PITR) sont activées. |
| Réseau Cloud SQL | Private Services Access relie le VPC au réseau de service de Google. Cloud SQL réserve `10.20.0.0/24` pour cette liaison, en plus du sous-réseau des VM, et reçoit uniquement une IP privée. APP se connecte via le Cloud SQL Auth Proxy avec son identité IAM. |
| Cloud Storage | Un bucket privé pour les fichiers, accessible au compte de service APP. Un second bucket privé et versionné conserve l’état Terraform. Terraform verrouille l’état distant pendant ses opérations pour coordonner les modifications. |
| Secret Manager | APP et TURN ont chacun leur compte de service. Les deux peuvent lire le secret HMAC commun. APP peut aussi recevoir l’accès à des secrets supplémentaires déclarés par leur nom. |
| DNS | Zone publique pour `segfault.isen.fedyna.fr`. Le domaine principal pointe vers APP. `turn.segfault.isen.fedyna.fr` pointe vers TURN. Le TTL est de 900 s. |
| SSH d’exploitation | IAP autorise le tunnel TCP 22 sur les deux VM. OS Login donne les droits Linux via les identités Google de l’équipe. Les comptes d’exploitation ont aussi un accès en lecture aux ressources Compute du projet pour que `gcloud` trouve les VM. |

| Source | Destination | Ports autorisés |
|---|---|---|
| Internet | APP | TCP 80/443 pour HTTP, HTTPS et WSS |
| Internet | TURN | TCP et UDP 3478 pour STUN/TURN. UDP 49160–49259 pour le relais média |
| APP (`10.10.0.10`) | TURN | TCP 9641 pour que Prometheus récupère les métriques de coturn |
| Proxys IAP (`35.235.240.0/20`) | APP et TURN | TCP 22 pour l’administration SSH |

## 1. Valider sur ton poste

Depuis la racine du dépôt, avec Terraform 1.9 ou plus récent et un accès au registre HashiCorp.

```bash
terraform -chdir=infra/terraform fmt -check -recursive
terraform -chdir=infra/terraform init -backend=false -input=false
terraform -chdir=infra/terraform validate
terraform -chdir=infra/terraform/bootstrap init -backend=false -input=false
terraform -chdir=infra/terraform/bootstrap validate
```

Cette étape télécharge le provider et exécute les mêmes vérifications Terraform que la CI, sans compte GCP.

## 2. Préparer ton projet GCP et le bucket d’état

Dans la console Google Cloud, crée ou sélectionne un projet Senzio lié à ta facturation d’essai. Récupère son **ID** dans le sélecteur de projet et installe `gcloud`. Pour ce premier lancement, utilise un compte habilité à activer les API, créer les ressources et gérer les droits IAM du projet.

**Budget.** Les deux VM, les IPv4 publiques, Cloud SQL, Cloud DNS, le stockage et le trafic peuvent consommer les 273 € de crédit d’essai. Le gabarit `db-f1-micro` définit déjà le CPU et la RAM et réduit le coût de la base pour les essais. L’offre distincte Cloud SQL de 30 jours impose son propre gabarit et ne prend pas en charge les sauvegardes quotidiennes ni le PITR. Tu peux estimer le coût à Paris et créer une alerte de budget avant de provisionner. Une alerte signale la dépense sans l’arrêter. [Programme d’essai GCP](https://docs.cloud.google.com/free/docs/free-cloud-features) · [Essai Cloud SQL](https://docs.cloud.google.com/sql/docs/postgres/free-trial-instance) · [Calculateur GCP](https://cloud.google.com/products/calculator) · [Alertes de budget](https://docs.cloud.google.com/billing/docs/how-to/budgets)

```bash
export PROJECT_ID="senzio-xxxxxx" # Remplace par l’identifiant réel.
gcloud auth login
gcloud config set project "$PROJECT_ID"
gcloud auth application-default login
gcloud services enable serviceusage.googleapis.com storage.googleapis.com --project="$PROJECT_ID"
```

Le premier login sert aux commandes `gcloud`. Le second crée les identifiants locaux ADC que le provider Google et le backend GCS utilisent. [Authentification Terraform sur GCP](https://docs.cloud.google.com/docs/terraform/authentication)

Terraform a besoin d’un bucket déjà créé pour ouvrir son état GCS. Le dossier `bootstrap/` crée uniquement ce bucket et garde son propre état local. Fais cette étape une fois, depuis un poste de l’équipe, et sauvegarde `infra/terraform/bootstrap/terraform.tfstate` dans un espace privé.

```bash
terraform -chdir=infra/terraform/bootstrap init
terraform -chdir=infra/terraform/bootstrap plan -var="project_id=$PROJECT_ID" -out=bootstrap.tfplan
terraform -chdir=infra/terraform/bootstrap show bootstrap.tfplan
# Si le plan crée uniquement le bucket attendu, applique le plan relu.
terraform -chdir=infra/terraform/bootstrap apply bootstrap.tfplan
```

## 3. Planifier puis provisionner depuis un poste d’équipe

```bash
cp infra/terraform/terraform.tfvars.example infra/terraform/terraform.tfvars
# Dans terraform.tfvars, renseigne le même project_id et ton compte Google dans operator_members.
STATE_BUCKET="$(terraform -chdir=infra/terraform/bootstrap output -raw state_bucket)"
terraform -chdir=infra/terraform init -backend-config="bucket=$STATE_BUCKET"
terraform -chdir=infra/terraform plan -out=senzio.tfplan
terraform -chdir=infra/terraform show senzio.tfplan
```

Lis d’abord les lignes qui créent les VM et la base. Retrouve `db-f1-micro`, `ipv4_enabled = false` et les quatre règles de pare-feu. Dans un projet neuf, le plan doit prévoir des créations. Si l’ancien squelette a déjà créé le VPC avec un état local, sauvegarde cet état et remplace la commande d’initialisation par `terraform -chdir=infra/terraform init -migrate-state -backend-config="bucket=$STATE_BUCKET"` pour que Terraform garde la trace des ressources existantes.

Quand le projet, les ressources et leur coût te conviennent, exécute le plan enregistré.

```bash
terraform -chdir=infra/terraform apply senzio.tfplan
terraform -chdir=infra/terraform output
terraform -chdir=infra/terraform plan
```

Le dernier `plan` doit indiquer qu’il n’y a plus de changement après stabilisation des API. Le bucket d’état est commun à l’équipe. Les identifiants, fichiers d’état, fichiers `.tfvars` locaux et plans restent hors de Git.

## 4. Vérifier et raccorder les services

- **SSH.** Vérifie la connexion aux deux VM avec `gcloud compute ssh senzio-app --zone=europe-west9-a --tunnel-through-iap`, puis avec `senzio-turn`. Utilise le compte renseigné dans `operator_members`.
- **Cloud SQL.** Dans la console, vérifie l’IP privée, la sauvegarde et le PITR. La sortie Terraform `cloud_sql` fournit `CLOUDSQL_INSTANCE`, `DB_NAME` et `DB_USER` pour Compose APP. L’identité IAM permet de se connecter. Les migrations devront attribuer les droits PostgreSQL sur les schémas et tables utilisés par l’application. [Droits PostgreSQL pour les identités IAM](https://docs.cloud.google.com/sql/docs/postgres/add-manage-iam-users)
- **DNS.** Transmets la sortie `dns_name_servers` à l’administrateur de la zone parente pour déléguer `segfault.isen.fedyna.fr`. Fais vérifier les enregistrements existants sous ce nom avant la délégation. Ensuite, `dig +short segfault.isen.fedyna.fr A` et `dig +short turn.segfault.isen.fedyna.fr A` doivent correspondre à la sortie `vm_addresses`. [Délégation d’une zone Cloud DNS](https://docs.cloud.google.com/dns/docs/dns-overview#delegated_subzone)
- **Secret TURN.** Terraform crée le secret et les droits. Ajoute la première valeur au moment du déploiement, puis fournis la même version au backend et à coturn. Par exemple, `openssl rand -hex 32 | tr -d '\n' | gcloud secrets versions add senzio-turn-hmac --data-file=- --project="$PROJECT_ID"` génère et transfère la valeur sans l’inscrire dans Terraform.

Les dossiers [Compose APP](compose/vm-app) et [Compose TURN](compose/vm-turn) décrivent les conteneurs. Une fois les VM créées, leur installation et le démarrage des stacks se font au déploiement. Les réservations d’IP et les disques peuvent continuer à consommer du crédit quand les VM sont arrêtées. Pour retirer un environnement d’essai, commence par relire `terraform -chdir=infra/terraform plan -destroy`. Cloud SQL est protégé contre la suppression. Pour supprimer intentionnellement l’instance, il faut d’abord sauvegarder les données, appliquer `sql_deletion_protection = false`, puis relire le plan de suppression. Le bucket d’état reste géré séparément.
