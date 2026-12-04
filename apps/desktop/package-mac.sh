#!/bin/bash
set -euo pipefail

image=desktop-release/RoastMyTokens-mac-universal.dmg
builder=(./node_modules/.bin/electron-builder --mac --universal --publish never -c.forceCodeSigning=true)

if [[ -z "${CSC_LINK:-}${CSC_KEY_PASSWORD:-}${APPLE_ID:-}${APPLE_APP_SPECIFIC_PASSWORD:-}${APPLE_TEAM_ID:-}" ]]; then
  # A local signature seals the finished bundle, including the renamed Electron helpers.
  signing=adhoc
  # Actions exposes a missing secret as an empty variable. electron-builder
  # interprets a defined CSC_LINK as a certificate path, even when it is empty.
  unset CSC_LINK CSC_KEY_PASSWORD
  "${builder[@]}" -c.mac.notarize=false
  codesign --sign - "$image"
else
  : "${CSC_LINK:?Set the Developer ID Application certificate.}"
  : "${CSC_KEY_PASSWORD:?Set the certificate password.}"
  : "${APPLE_ID:?Set the Apple ID for notarization.}"
  : "${APPLE_APP_SPECIFIC_PASSWORD:?Set the app-specific password for notarization.}"
  : "${APPLE_TEAM_ID:?Set the Apple Developer team ID.}"
  signing=notarized
  # electron-builder signs and staples the app before putting it on the disk image.
  "${builder[@]}" "-c.mac.identity=$APPLE_TEAM_ID" -c.mac.notarize=true -c.dmg.sign=true
  result=$(mktemp)
  trap 'rm -f "$result"' EXIT
  xcrun notarytool submit "$image" --apple-id "$APPLE_ID" --password "$APPLE_APP_SPECIFIC_PASSWORD" \
    --team-id "$APPLE_TEAM_ID" --wait --output-format json > "$result"
  plutil -extract status raw -o - "$result" | grep -Fx Accepted
  xcrun stapler staple "$image"
  xcrun stapler validate "$image"
fi

codesign --verify --strict "$image"
echo "Mac signing status: $signing"
if [[ -n "${GITHUB_OUTPUT:-}" ]]; then
  echo "signing=$signing" >> "$GITHUB_OUTPUT"
fi
