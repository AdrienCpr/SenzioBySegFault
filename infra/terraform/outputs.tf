output "vpc_id" {
  value = google_compute_network.vpc.id
}

output "vm_addresses" {
  description = "Adresses privées et IPv4 publiques réservées d'APP et TURN"
  value = {
    for role, vm in google_compute_instance.vm : role => {
      private_ip = vm.network_interface[0].network_ip
      public_ip  = google_compute_address.public[role].address
    }
  }
}

output "dns_name_servers" {
  description = "Serveurs NS à déléguer pour le domaine Senzio dans la zone parente"
  value       = google_dns_managed_zone.public.name_servers
}

output "files_bucket" {
  description = "Nom du bucket privé des fichiers partagés"
  value       = google_storage_bucket.files.name
}

output "cloud_sql" {
  description = "Valeurs CLOUDSQL_INSTANCE, DB_NAME et DB_USER attendues par Compose"
  value = {
    connection_name = google_sql_database_instance.postgres.connection_name
    database        = google_sql_database.senzio.name
    iam_user        = google_sql_user.app.name
  }
}

output "deployment" {
  description = "Paramètres de déploiement Compose et IAP"
  value = {
    zone   = var.zone
    domain = trimsuffix(var.dns_domain, ".")
  }
}
