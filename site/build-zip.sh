#!/bin/bash
# Builds site/public/pickem.zip from the extension files (Mac helper ships as source; install.sh builds it).
set -e
cd "$(dirname "$0")/.."
rm -f site/public/pickem.zip
zip -rq site/public/pickem.zip manifest.json background.js content panel file offscreen lib icons README.md mac-app -x "*.DS_Store" "mac-app/PickEmHelper"
echo "Built site/public/pickem.zip ($(du -h site/public/pickem.zip | cut -f1))"
