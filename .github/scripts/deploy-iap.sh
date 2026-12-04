#!/usr/bin/env bash
set -euo pipefail
umask 077

bundle=$(mktemp -d)
trap 'rm -rf -- "$bundle"' EXIT

outputs=$(terraform -chdir=infra/terraform output -json)
zone=$(jq -er '.deployment.value.zone' <<< "$outputs")
domain=$(jq -er '.deployment.value.domain' <<< "$outputs")
cloudsql_instance=$(jq -er '.cloud_sql.value.connection_name' <<< "$outputs")
db_user=$(jq -er '.cloud_sql.value.iam_user | @uri' <<< "$outputs")
db_name=$(jq -er '.cloud_sql.value.database | @uri' <<< "$outputs")
turn_public_ip=$(jq -er '.vm_addresses.value.turn.public_ip' <<< "$outputs")
turn_private_ip=$(jq -er '.vm_addresses.value.turn.private_ip' <<< "$outputs")

for stack in app turn; do
  mkdir "$bundle/$stack"
  cp "infra/compose/vm-$stack/docker-compose.yml" "$bundle/$stack/"
  cp .github/scripts/deploy-vm.sh "$bundle/$stack/"
  printf 'GCP_PROJECT=%s\nGCP_REGISTRY=%s\nTURN_SECRET_VERSION=%s\n' \
    "$GCP_PROJECT" "$GCP_REGISTRY" "$TURN_SECRET_VERSION" > "$bundle/$stack/compose.env"
done

printf '%s\n' "APP_DOMAIN=$domain" "ACME_EMAIL=$ACME_EMAIL" \
  "FRONTEND_IMAGE=$FRONTEND_IMAGE" "BACKEND_IMAGE=$BACKEND_IMAGE" "WORKER_QOS_IMAGE=$WORKER_QOS_IMAGE" \
  "CLOUDSQL_INSTANCE=$cloudsql_instance" "DB_USER=$db_user" "DB_NAME=$db_name" \
  "AZURE_TENANT_ID=$ENTRA_TENANT_ID" "AZURE_API_CLIENT_ID=$ENTRA_API_CLIENT_ID" >> "$bundle/app/compose.env"
printf '%s\n' "TURN_DOMAIN=turn.$domain" "TURN_PUBLIC_IP=$turn_public_ip" \
  "TURN_PRIVATE_IP=$turn_private_ip" >> "$bundle/turn/compose.env"

ssh-keygen -q -t ed25519 -N '' -f "$bundle/iap-key"
for stack in turn app; do
  ssh=(gcloud compute ssh "senzio-$stack" --quiet --project="$GCP_PROJECT" --zone="$zone"
    --tunnel-through-iap --ssh-key-file="$bundle/iap-key" --ssh-key-expire-after=30m
    --strict-host-key-checking=yes --ssh-flag=-T --ssh-flag=-oBatchMode=yes)
  for attempt in {1..12}; do
    if "${ssh[@]}" --command true < /dev/null; then
      break
    fi
    if (( attempt == 12 )); then
      exit 1
    fi
    sleep 10
  done

  remote='set -euo pipefail
    umask 077
    bundle=$(mktemp -d)
    trap "rm -rf -- \"$bundle\"" EXIT
    tar -xf - -C "$bundle"
    bash "$bundle/deploy-vm.sh" "$bundle" '"$stack"
  tar -cf - -C "$bundle/$stack" docker-compose.yml compose.env deploy-vm.sh |
    "${ssh[@]}" --command "sudo -n bash -c '$remote'"
done

curl --fail --silent --show-error --retry 8 --retry-all-errors --retry-delay 5 \
  --connect-timeout 5 --max-time 10 "https://$domain/health" |
  jq -e '.status == "ok"'
