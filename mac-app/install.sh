#!/bin/bash
# Installs the PickEm clipboard helper and tells your browsers PickEm may use it.
# Run once:  bash mac-app/install.sh      (undo with: bash mac-app/uninstall.sh)
set -euo pipefail
cd "$(dirname "$0")"

NAME="com.pickem.helper"
EXT_ID="$(tr -d '[:space:]' < EXTENSION_ID)"
DEST="$HOME/Library/Application Support/PickEm"

bash ./build.sh
mkdir -p "$DEST"
cp PickEmHelper "$DEST/PickEmHelper"
chmod 755 "$DEST/PickEmHelper"

MANIFEST=$(cat <<JSON
{
  "name": "$NAME",
  "description": "PickEm clipboard helper: puts real GIF and video files on the clipboard",
  "path": "$DEST/PickEmHelper",
  "type": "stdio",
  "allowed_origins": ["chrome-extension://$EXT_ID/"]
}
JSON
)

# Register with every Chromium-based browser that's installed
installed=0
for BROWSER_DIR in \
  "$HOME/Library/Application Support/Google/Chrome" \
  "$HOME/Library/Application Support/Google/Chrome Beta" \
  "$HOME/Library/Application Support/Google/Chrome Canary" \
  "$HOME/Library/Application Support/Arc/User Data" \
  "$HOME/Library/Application Support/BraveSoftware/Brave-Browser" \
  "$HOME/Library/Application Support/Microsoft Edge" \
  "$HOME/Library/Application Support/Chromium" \
  "$HOME/Library/Application Support/Vivaldi" ; do
  if [ -d "$BROWSER_DIR" ]; then
    mkdir -p "$BROWSER_DIR/NativeMessagingHosts"
    printf '%s\n' "$MANIFEST" > "$BROWSER_DIR/NativeMessagingHosts/$NAME.json"
    echo "Registered with: ${BROWSER_DIR#$HOME/Library/Application Support/}"
    installed=1
  fi
done
[ "$installed" = 1 ] || echo "No supported browser found."
echo "Done. Reload PickEm on chrome://extensions (or arc://extensions)."
