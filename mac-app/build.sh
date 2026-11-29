#!/bin/bash
# Builds the PickEm clipboard helper next to this script.
set -euo pipefail
cd "$(dirname "$0")"
swiftc -O -swift-version 5 -framework AppKit main.swift -o PickEmHelper
codesign --force -s - PickEmHelper >/dev/null 2>&1 || true
echo "Built $(pwd)/PickEmHelper"
