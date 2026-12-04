variable "project_id" {
  description = "Identifiant du projet GCP"
  type        = string
}

variable "region" {
  description = "Région GCP (Paris)"
  type        = string
  default     = "europe-west9"
}

variable "zone" {
  description = "Zone GCP des VM"
  type        = string
  default     = "europe-west9-a"
}

variable "subnet_cidr" {
  description = "Plage du sous-réseau senzio-vpc"
  type        = string
  default     = "10.10.0.0/24"
}

variable "dns_domain" {
  description = "Domaine public de l'application, délégué à la zone Cloud DNS Senzio"
  type        = string
  default     = "segfault.isen.fedyna.fr"
}

variable "operator_members" {
  description = "Comptes Google ou groupes autorisés à administrer les deux VM par IAP et OS Login (user: ou group:)"
  type        = set(string)

  validation {
    condition = length(var.operator_members) > 0 && alltrue([
      for member in var.operator_members : can(regex("^(user|group):[^@\\s]+@[^@\\s]+$", member))
    ])
    error_message = "Indiquer au moins un compte user:adresse ou un groupe group:adresse."
  }
}

variable "app_secret_ids" {
  description = "Identifiants des secrets applicatifs supplémentaires accessibles à APP"
  type        = set(string)
  default     = []

  validation {
    condition = alltrue([
      for id in var.app_secret_ids :
      id != "senzio-turn-hmac" && can(regex("^[A-Za-z0-9_-]{1,255}$", id))
    ])
    error_message = "Utiliser de 1 à 255 lettres, chiffres, tirets ou underscores. Le secret commun senzio-turn-hmac est déjà déclaré."
  }
}

variable "sql_deletion_protection" {
  description = "Protection de Cloud SQL contre la suppression via Terraform et via GCP"
  type        = bool
  default     = true
}

variable "delivery_service_account" {
  description = "Adresse du compte de service GCP du job de production, provisionné par bootstrap-delivery.sh"
  type        = string
  default     = null

  validation {
    condition = var.delivery_service_account == null || can(regex(
      "^[^@\\s]+@[^@\\s]+[.]iam[.]gserviceaccount[.]com$", var.delivery_service_account
    ))
    error_message = "Indiquer l’adresse e-mail du compte de service de livraison ou null."
  }
}
