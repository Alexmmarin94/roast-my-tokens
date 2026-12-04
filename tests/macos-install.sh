#!/bin/bash
set -euo pipefail

image=${1:?Pass the release DMG.}
signing=${2:?Pass the expected signing status.}
scratch=$(mktemp -d)
volume="$scratch/volume"
installed="$scratch/Applications/RoastMyTokens.app"
mkdir -p "$volume" "$scratch/Applications"
cleanup() {
  if mount | grep -Fq " on $volume "; then hdiutil detach "$volume"; fi
  # Chromium helpers can finish writing to the disposable profile just after the app exits.
  node --input-type=module -e '
    import { rm } from "node:fs/promises";
    await rm(process.argv[1], { recursive: true, force: true, maxRetries: 8, retryDelay: 200 });
  ' "$scratch"
}
trap cleanup EXIT

hdiutil verify "$image"
codesign --verify --strict --verbose=2 "$image"
hdiutil attach -nobrowse -readonly -mountpoint "$volume" "$image"
[[ "$(readlink "$volume/Applications")" == /Applications ]]
ditto "$volume/RoastMyTokens.app" "$installed"
hdiutil detach "$volume"

executable="$installed/Contents/MacOS/RoastMyTokens"
lipo "$executable" -verify_arch arm64 x86_64
lipo "$installed/Contents/Frameworks/Electron Framework.framework/Electron Framework" -verify_arch arm64 x86_64
codesign --verify --deep --strict --all-architectures --verbose=2 "$installed"

# Assess a separate copy with a browser-download quarantine attribute. Keep the
# functional launch independent of interactive first-open dialogs on CI.
download="$scratch/download/RoastMyTokens.app"
mkdir "$scratch/download"
ditto "$installed" "$download"
quarantine=$(printf '0083;%x;Safari;' "$(date +%s)")
xattr -w com.apple.quarantine "$quarantine" "$download"
case "$signing" in
  notarized)
    developer_id='anchor apple generic and certificate leaf[field.1.2.840.113635.100.6.1.13] exists'
    codesign --verify --strict "-R=$developer_id" "$image"
    codesign --verify --all-architectures --strict "-R=$developer_id" "$download"
    xcrun stapler validate "$image"
    xcrun stapler validate "$download"
    spctl --assess --type open --context context:primary-signature --verbose=4 "$image"
    spctl --assess --type execute --verbose=4 "$download"
    syspolicy_check distribution "$download"
    ;;
  adhoc)
    codesign --display --verbose=4 "$download" 2>&1 | grep -Fx 'Signature=adhoc'
    # Gatekeeper normally requires the owner to approve an unidentified developer.
    # Check its diagnosis separately from the cryptographic integrity check above.
    if assessment=$(spctl --assess --type execute --verbose=4 "$download" 2>&1); then
      echo "This runner's policy accepted the ad-hoc build."
    else
      echo "$assessment"
      grep -Ei 'rejected|unidentified developer|unnotarized' <<< "$assessment"
    fi
    ;;
  *) echo "Unexpected signing status: $signing" >&2; exit 1 ;;
esac

ROAST_TEST_MAC_APP="$installed" node --test tests/desktop.smoke.ts

# Launch through Finder's Launch Services entry point with a fresh profile.
open -W -n --env "ROAST_DATA_DIR=$scratch/finder-profile" -a "$installed" &
finder_launch=$!
for ((attempt=0; attempt<60; attempt++)); do
  if [[ -f "$scratch/finder-profile/account-salt" ]] && curl -fsS http://127.0.0.1:4175/ -o "$scratch/dashboard.html"; then
    grep -Fq 'RoastMyTokens' "$scratch/dashboard.html"
    pid=$(lsof -nP -t -iTCP:4175 -sTCP:LISTEN)
    process_name=$(ps -ww -p "$pid" -o comm=)
    [[ "${process_name##*/}" == RoastMyTokens ]]
    kill "$pid"
    # The test ends the app with SIGTERM after confirming its dashboard is available.
    wait "$finder_launch" || true
    echo "Finder launch opened the installed dashboard on $(uname -m)."
    exit 0
  fi
  sleep 1
done
echo "The installed app did not open its dashboard through Launch Services." >&2
exit 1
