terraform {
  required_version = ">= 1.9"

  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 6.0"
    }
  }
}

variable "project_id" {
  description = "Identifiant du projet GCP qui héberge le bucket d'état"
  type        = string
}

variable "region" {
  description = "Région du bucket d'état"
  type        = string
  default     = "europe-west9"
}

provider "google" {
  project = var.project_id
  region  = var.region
}

resource "google_storage_bucket" "state" {
  name                        = "${var.project_id}-senzio-tfstate"
  location                    = var.region
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"

  versioning {
    enabled = true
  }

  lifecycle {
    # L'infrastructure principale dépend de ce bucket pour retrouver son état.
    prevent_destroy = true
  }
}

output "state_bucket" {
  description = "Bucket utilisé lors du terraform init de l'infrastructure Senzio"
  value       = google_storage_bucket.state.name
}
