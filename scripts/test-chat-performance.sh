#!/usr/bin/env bash
set -euo pipefail

# Use the normal embedded service first. Back up the generated web bundle
# before building the instrumented service and restore it even on failure.
mkdir -p .artifacts
scenario() {
  COVE_BROWSER_ARTIFACT_DIR=".artifacts/frontend-acceptance/$1" \
    COVE_BROWSER_SCENARIO="$1" node apps/web/e2e/acceptance.mjs
}
export COVE_HISTORY_TURNS=5000
scenario long-history
scenario long-history-single
dist=services/local-service/internal/webassets/content/dist
scratch=$(mktemp -d .artifacts/probe.XXXXXXXX)
mv "$dist" "$scratch/production"
restore() {
  if [[ -d "$dist" ]]; then mv "$dist" "$scratch/instrumented"; fi
  mv "$scratch/production" "$dist"
}
trap restore EXIT
(cd apps/web && node e2e/build-render-probe.mjs)
export COVE_BROWSER_SERVICE_BIN="$scratch/service"
(cd services/local-service && ../../scripts/go build -o "../../$COVE_BROWSER_SERVICE_BIN" ./cmd/cove-local-service)
scenario stream-render
scenario stream-render-single
