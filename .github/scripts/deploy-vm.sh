#!/usr/bin/env bash
set -euo pipefail
umask 077

bundle=$1
stack=$2
env_file="$bundle/compose.env"

if ! command -v jq >/dev/null || ! docker compose version >/dev/null 2>&1; then
  export DEBIAN_FRONTEND=noninteractive
  apt-get -o DPkg::Lock::Timeout=120 update
  apt-get -o DPkg::Lock::Timeout=120 install -y --no-install-recommends ca-certificates curl jq
  if ! docker compose version >/dev/null 2>&1; then
    install -m 0755 -d /etc/apt/keyrings
    curl --fail --silent --show-error --location https://download.docker.com/linux/debian/gpg \
      -o /etc/apt/keyrings/docker.asc
    chmod a+r /etc/apt/keyrings/docker.asc
    echo 'deb [signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/debian bookworm stable' \
      > /etc/apt/sources.list.d/senzio-docker.list
    apt-get -o DPkg::Lock::Timeout=120 update
    apt-get -o DPkg::Lock::Timeout=120 install -y --no-install-recommends docker-ce docker-compose-plugin
  fi
fi
systemctl enable --now docker

project=$(sed -n 's/^GCP_PROJECT=//p' "$env_file")
registry=$(sed -n 's/^GCP_REGISTRY=//p' "$env_file")
secret_version=$(sed -n 's/^TURN_SECRET_VERSION=//p' "$env_file")
[[ "$project" =~ ^[a-z][a-z0-9-]+$ && "$secret_version" =~ ^[1-9][0-9]*$ ]]

token=$(curl --fail --silent --show-error --retry 3 -H 'Metadata-Flavor: Google' \
  'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token' |
  jq -er '.access_token')
turn_secret=$(curl --fail --silent --show-error --retry 5 --retry-all-errors \
  -H "Authorization: Bearer $token" \
  "https://secretmanager.googleapis.com/v1/projects/$project/secrets/senzio-turn-hmac/versions/$secret_version:access" |
  jq -er '.payload.data' | base64 --decode)
[[ "$turn_secret" =~ ^[a-fA-F0-9]{64}$ ]] || {
  echo "La version $secret_version de senzio-turn-hmac doit contenir 64 caractères hexadécimaux." >&2
  exit 1
}
printf 'TURN_HMAC_SECRET=%s\n' "$turn_secret" >> "$env_file"
unset turn_secret

export DOCKER_CONFIG="$bundle/docker-config"
if [[ "$stack" == app ]]; then
  printf '%s' "$token" |
    docker login --username oauth2accesstoken --password-stdin "$registry"
fi
unset token

compose=(docker compose --env-file "$env_file" -f "$bundle/docker-compose.yml")
if [[ "$stack" == app ]]; then
  compose+=(--profile qos)
fi
"${compose[@]}" config -q
"${compose[@]}" pull

if [[ "$stack" == app ]]; then
  "${compose[@]}" up -d --no-deps --pull never cloudsql-proxy
  # Attendre le proxy avant de migrer, puis démarrer le backend de cette version.
  "${compose[@]}" run --rm --no-deps -T --pull never backend node -e '
    const net = require("node:net");
    const attempt = (remaining) => {
      const socket = net.connect(5432, "cloudsql-proxy");
      socket.setTimeout(3000, () => socket.destroy(new Error("Délai de connexion dépassé")));
      socket.once("connect", () => socket.destroy());
      socket.once("error", (error) => {
        if (remaining === 0) {
          console.error(error.message);
          process.exitCode = 1;
        } else {
          setTimeout(() => attempt(remaining - 1), 2000);
        }
      });
    };
    attempt(15);
  '
  "${compose[@]}" run --rm --no-deps -T --pull never backend node dist/db/migrate-cli.js
fi
"${compose[@]}" up -d --pull never --wait --wait-timeout 120

install -d -m 0700 "/opt/senzio/$stack"
install -m 0600 "$env_file" "/opt/senzio/$stack/.env"
install -m 0600 "$bundle/docker-compose.yml" "/opt/senzio/$stack/docker-compose.yml"
