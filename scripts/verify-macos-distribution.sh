#!/bin/sh
# Check the actual final artifacts even if the packaging environment changes.
set -eu
app="${1:?Provide the packaged app}"
dmg="${2:?Provide the disk image}"
for artifact in "$app" "$dmg"; do
  codesign --verify --strict "$artifact"
  codesign -dv --verbose=4 "$artifact" 2>&1 | grep -q '^Authority=Developer ID Application:' || {
    echo "Expected a Developer ID Application signature." >&2
    exit 1
  }
  xcrun stapler validate "$artifact"
done
spctl --assess --type execute "$app"
spctl --assess --type open --context context:primary-signature "$dmg"
