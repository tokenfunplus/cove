#!/bin/sh
set -eu
if [ "$(uname -s)" != Darwin ] || [ "$(uname -m)" != arm64 ]; then
  echo "Skipping the optional Apple Silicon pixel runtime on this build host."
  exit 0
fi
cove_root="$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)"
cove_target="$cove_root/.artifacts/pixel-build"
MACOSX_DEPLOYMENT_TARGET=13.3 cargo build --locked --release \
  --manifest-path "$cove_root/scripts/native/pixel-worker/Cargo.toml" --target-dir "$cove_target"
mkdir -p "$cove_root/.artifacts/speech"
cp "$cove_target/release/cove-pixel-worker" "$cove_root/.artifacts/speech/"
