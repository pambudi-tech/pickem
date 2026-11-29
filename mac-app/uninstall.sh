#!/bin/bash
# Removes the PickEm clipboard helper and its browser registrations.
set -uo pipefail
NAME="com.pickem.helper"
rm -rf "$HOME/Library/Application Support/PickEm" "$HOME/Library/Caches/PickEm"
find "$HOME/Library/Application Support" -path "*NativeMessagingHosts/$NAME.json" -maxdepth 5 -print -delete 2>/dev/null
echo "PickEm helper removed."
