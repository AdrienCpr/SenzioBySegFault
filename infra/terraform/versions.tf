terraform {
  required_version = ">= 1.9"

  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 6.0"
    }
  }

  # Le bucket est créé par bootstrap/ et son nom est fourni à terraform init.
  backend "gcs" {
    prefix = "env/prod"
  }
}
