#!/usr/bin/env bash
set -euo pipefail

check_main() {
  local head
  head=$(curl --fail --silent --show-error --retry 2 --max-time 10 \
    -H "Authorization: Bearer $GITHUB_TOKEN" -H 'Accept: application/vnd.github+json' \
    "$GITHUB_API_URL/repos/$GITHUB_REPOSITORY/git/ref/heads/main" |
    jq -er '.object.sha')
  if [[ "$head" != "$GITHUB_SHA" ]]; then
    echo "::error::Le run cible $GITHUB_SHA, mais main est à $head. Lancer la CI depuis le dernier commit." >&2
    return 1
  fi
}

check_main
plan=$(mktemp "$RUNNER_TEMP/senzio.XXXXXX.tfplan")
trap 'rm -f -- "$plan"' EXIT
terraform -chdir=infra/terraform init -input=false -lockfile=readonly -backend-config="bucket=$TF_STATE_BUCKET"
terraform -chdir=infra/terraform plan -input=false -lock-timeout=5m -no-color -out="$plan"
check_main
terraform -chdir=infra/terraform apply -input=false -lock-timeout=5m -no-color "$plan"
{
  echo '### Serveurs DNS à déléguer'
  terraform -chdir=infra/terraform output -json dns_name_servers | jq -r '.[] | "- " + .'
  echo '### Identité PostgreSQL APP'
  terraform -chdir=infra/terraform output -json cloud_sql | jq -r '.iam_user'
} >> "$GITHUB_STEP_SUMMARY"
