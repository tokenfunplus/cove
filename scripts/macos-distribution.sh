# Shared by the package builder and the existing-app signing command.
# Run in subshells so that artifact paths do not shadow caller variables.
sign_distribution_app() (
  cove_app="$1"
  cove_identity="$2"
  cove_quick_look="Contents/PlugIns/CoveQuickLook.appex"
  if [ -d "$cove_app/Contents/Resources/diffusion" ]; then
    find "$cove_app/Contents/Resources/diffusion" -type f \( -name '*.dylib' -o -name cove-image-worker \) -exec codesign --force --options runtime --timestamp --sign "$cove_identity" {} +
  fi
  if [ -d "$cove_app/Contents/Resources/inference" ]; then
    find "$cove_app/Contents/Resources/inference" -type f ! -name LICENSE -exec codesign --force --options runtime --timestamp --sign "$cove_identity" {} +
  fi
  if [ -d "$cove_app/Contents/Resources/speech" ]; then
    find "$cove_app/Contents/Resources/speech" -type f \( -name '*.dylib' -o -name cove-speech-worker -o -name cove-processing-worker -o -name cove-pixel-worker -o -name pocket-tts \) -exec codesign --force --options runtime --timestamp --sign "$cove_identity" {} +
  fi
  codesign --force --options runtime --timestamp --sign "$cove_identity" "$cove_app/Contents/Resources/cove-reader"
  codesign --force --options runtime --timestamp --sign "$cove_identity" "$cove_app/Contents/Resources/cove-word-timing"
  codesign --force --options runtime --timestamp \
    --identifier io.github.tokenfunplus.cove.local-service \
    --sign "$cove_identity" "$cove_app/Contents/Resources/cove-local-service"
  codesign --force --options runtime --timestamp --sign "$cove_identity" "$cove_app/Contents/MacOS/coveapp"
  codesign --force --options runtime --timestamp --sign "$cove_identity" "$cove_app/Contents/Helpers/cove"
  codesign --force --options runtime --timestamp --entitlements "$cove_root/apps/macos/QuickLook/Preview.entitlements" \
    --sign "$cove_identity" "$cove_app/$cove_quick_look"
  codesign --force --options runtime --timestamp --entitlements "$cove_root/apps/macos/Resources/Cove.entitlements" \
    --sign "$cove_identity" "$cove_app"
  codesign --verify --deep --strict "$cove_app"
)

submit_for_notarization() {
  cove_submission="$1"
  cove_result="$2"
  xcrun notarytool submit "$cove_submission" --keychain-profile "$cove_profile" --wait --output-format json > "$cove_result"
  cove_status="$(plutil -extract status raw -o - "$cove_result")"
  [ "$cove_status" = Accepted ] || fail "Notarization was not accepted; inspect $cove_result"
}

notarize_distribution_app() (
  cove_app="$1"
  cove_output="$2"
  cove_profile="$3"
  cove_stage="$(mktemp -d "${TMPDIR:-/tmp}/cove-app-archive.XXXXXX")"
  trap 'rm -rf "$cove_stage"' EXIT
  ditto -c -k --keepParent "$cove_app" "$cove_stage/Cove.zip"
  submit_for_notarization "$cove_stage/Cove.zip" "$cove_output/app-notarization.json"
  xcrun stapler staple "$cove_app"
  xcrun stapler validate "$cove_app"
  spctl --assess --type execute --verbose "$cove_app"
)

notarize_distribution_image() (
  cove_dmg="$1"
  cove_output="$2"
  cove_profile="$3"
  cove_identity="$4"
  codesign --force --timestamp --sign "$cove_identity" "$cove_dmg"
  submit_for_notarization "$cove_dmg" "$cove_output/dmg-notarization.json"
  xcrun stapler staple "$cove_dmg"
  xcrun stapler validate "$cove_dmg"
  codesign --verify --strict "$cove_dmg"
  spctl --assess --type open --context context:primary-signature --verbose "$cove_dmg"
)
