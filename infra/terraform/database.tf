# Cloud SQL consomme une plage dédiée au peering, en dehors du sous-réseau des VM.
resource "google_compute_global_address" "sql_private_range" {
  name          = "senzio-sql-private-range"
  purpose       = "VPC_PEERING"
  address_type  = "INTERNAL"
  address       = "10.20.0.0"
  prefix_length = 24
  network       = google_compute_network.vpc.id
}

resource "google_service_networking_connection" "cloud_sql" {
  network                 = google_compute_network.vpc.id
  service                 = "servicenetworking.googleapis.com"
  reserved_peering_ranges = [google_compute_global_address.sql_private_range.name]

  depends_on = [google_project_service.api["servicenetworking.googleapis.com"]]
}

resource "google_sql_database_instance" "postgres" {
  name                = "senzio-db"
  database_version    = "POSTGRES_17"
  region              = var.region
  deletion_protection = var.sql_deletion_protection

  settings {
    edition = "ENTERPRISE"
    # Gabarit Google à cœurs partagés avec CPU et RAM prédéfinis.
    tier                        = "db-f1-micro"
    availability_type           = "ZONAL"
    deletion_protection_enabled = var.sql_deletion_protection

    ip_configuration {
      ipv4_enabled       = false
      private_network    = google_compute_network.vpc.id
      allocated_ip_range = google_compute_global_address.sql_private_range.name
      ssl_mode           = "ENCRYPTED_ONLY"
    }

    backup_configuration {
      enabled                        = true
      point_in_time_recovery_enabled = true
    }

    # Le proxy du Compose APP utilise l'identité de la VM pour se connecter.
    database_flags {
      name  = "cloudsql.iam_authentication"
      value = "on"
    }
  }

  depends_on = [
    google_project_service.api["sqladmin.googleapis.com"],
    google_service_networking_connection.cloud_sql,
  ]
}

resource "google_sql_database" "senzio" {
  name     = "senzio"
  instance = google_sql_database_instance.postgres.name
}

resource "google_project_iam_member" "app_cloud_sql" {
  for_each = toset(["roles/cloudsql.client", "roles/cloudsql.instanceUser"])

  project = var.project_id
  role    = each.key
  member  = google_service_account.vm["app"].member

  depends_on = [
    google_project_service.api["cloudresourcemanager.googleapis.com"],
    google_project_service.api["sqladmin.googleapis.com"],
  ]
}

resource "google_sql_user" "app" {
  # PostgreSQL attend l'adresse du compte de service sans ce suffixe.
  name     = trimsuffix(google_service_account.vm["app"].email, ".gserviceaccount.com")
  instance = google_sql_database_instance.postgres.name
  type     = "CLOUD_IAM_SERVICE_ACCOUNT"
}
