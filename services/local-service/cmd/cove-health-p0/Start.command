#!/bin/zsh
set -eu
umask 077
cd "${0:A:h}"
if [[ -f shortcut.py ]]; then
  base="${PWD:h:h:h:h}"
  dst="$base/.artifacts/health-p0"
  mkdir -p "$dst"
  (cd "$base" && make build-web)
  (cd "$base/services/local-service" && ../../scripts/go build -o "$dst/cove-health-p0" ./cmd/cove-health-p0)
  work=$(mktemp -d "${TMPDIR:-/tmp}/cove-setup.XXXXXXXX")
  trap 'rm -f "$work/Cove Health.shortcut" "$work/signed.shortcut"; rmdir "$work"' EXIT
  for variant in Steps Weight Check; do
    python3 shortcut.py --metric "${variant:l}" "$(scutil --get LocalHostName).local" "$work/Cove Health.shortcut"
    shortcuts sign --mode people-who-know-me -i "$work/Cove Health.shortcut" -o "$work/signed.shortcut"
    mv "$work/signed.shortcut" "$dst/Cove $variant.shortcut"
  done
  cp Start.command "$dst/Start.command"
  rm -f "$work/Cove Health.shortcut"
  rmdir "$work"
  cd "$dst"
fi
wifi=$(networksetup -listallhardwareports | awk '/Hardware Port: Wi-Fi/{getline; print $2; exit}')
if [[ -z "$wifi" ]] || ! ipconfig getifaddr "$wifi" >/dev/null; then
  echo "Connect this Mac to a private Wi-Fi network first."
  exit 1
fi
state="${PWD:h:h}/.scratch/health-p0"
mkdir -p "$state"
export COVE_DATA_DIR="$(mktemp -d "${TMPDIR:-/tmp}/cove-health.XXXXXXXX")"
trap 'rmdir "$COVE_DATA_DIR" 2>/dev/null || true' EXIT
open -R "$PWD/Cove Steps.shortcut"
./cove-health-p0 -interface "$wifi" -host-key "$state/host.seed"
