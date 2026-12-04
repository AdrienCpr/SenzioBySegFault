resource "google_dns_managed_zone" "public" {
  name        = "senzio-public"
  dns_name    = "${trimsuffix(var.dns_domain, ".")}."
  description = "Zone DNS publique de Senzio"
  visibility  = "public"

  depends_on = [google_project_service.api["dns.googleapis.com"]]
}

resource "google_dns_record_set" "public" {
  for_each = {
    app  = { prefix = "", vm = "app" }
    turn = { prefix = "turn.", vm = "turn" }
  }

  managed_zone = google_dns_managed_zone.public.name
  name         = "${each.value.prefix}${google_dns_managed_zone.public.dns_name}"
  type         = "A"
  ttl          = 900
  rrdatas      = [google_compute_address.public[each.value.vm].address]
}
