locals {
  delivery_members = var.delivery_service_account == null ? [] : ["serviceAccount:${var.delivery_service_account}"]
  ssh_members      = setunion(var.operator_members, toset(local.delivery_members))

  # Attribue l'accès SSH à chaque opérateur et au compte fédéré de livraison.
  vm_operators = {
    for pair in setproduct(toset(keys(local.vms)), local.ssh_members) :
    "${pair[0]}/${pair[1]}" => { vm = pair[0], member = pair[1] }
  }
}

resource "google_iap_tunnel_instance_iam_member" "ssh" {
  for_each = local.vm_operators

  instance = google_compute_instance.vm[each.value.vm].name
  zone     = google_compute_instance.vm[each.value.vm].zone
  role     = "roles/iap.tunnelResourceAccessor"
  member   = each.value.member

  condition {
    title      = "SSH uniquement"
    expression = "destination.port == 22"
  }

  depends_on = [google_project_service.api["iap.googleapis.com"]]
}

resource "google_compute_instance_iam_member" "os_login" {
  for_each = local.vm_operators

  instance_name = google_compute_instance.vm[each.value.vm].name
  zone          = google_compute_instance.vm[each.value.vm].zone
  role          = "roles/compute.osAdminLogin"
  member        = each.value.member
}

resource "google_service_account_iam_member" "os_login" {
  for_each = local.vm_operators

  service_account_id = google_service_account.vm[each.value.vm].name
  role               = "roles/iam.serviceAccountUser"
  member             = each.value.member
}

# gcloud a besoin des permissions de lecture projet et de découverte des VM.
resource "google_project_iam_member" "operator_compute_viewer" {
  for_each = local.ssh_members

  project = var.project_id
  role    = "roles/compute.viewer"
  member  = each.key

  depends_on = [
    google_project_service.api["cloudresourcemanager.googleapis.com"],
    google_project_service.api["compute.googleapis.com"],
  ]
}

resource "google_artifact_registry_repository_iam_member" "app_pull" {
  count = var.delivery_service_account == null ? 0 : 1

  project    = var.project_id
  location   = "europe-west9"
  repository = "senzio"
  role       = "roles/artifactregistry.reader"
  member     = google_service_account.vm["app"].member
}
