#!/usr/bin/env bash
set -euo pipefail

archive=trivy_0.77.0_Linux-64bit.tar.gz
curl --fail --silent --show-error --location --retry 3 \
  "https://github.com/aquasecurity/trivy/releases/download/v0.77.0/$archive" \
  --output "$RUNNER_TEMP/$archive"
printf '%s  %s\n' c9504e6ff8184b91e8e7266c84ad8538f76347f1e5488e07cb083855883cd9a6 \
  "$RUNNER_TEMP/$archive" | sha256sum --check
tar -xzf "$RUNNER_TEMP/$archive" -C "$RUNNER_TEMP" trivy
echo "$RUNNER_TEMP" >> "$GITHUB_PATH"
