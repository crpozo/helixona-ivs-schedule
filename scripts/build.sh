#!/usr/bin/env bash
# Prepares the two Lambda bundles in build/. The sync bundle includes a headless browser.
set -euo pipefail
cd "$(dirname "$0")/.."
rm -rf build && mkdir -p build/web build/sync
cp -r src/shared src/web build/web/ && echo '{"type":"module"}' > build/web/package.json
cp -r src/shared src/sync src/package.json build/sync/
# Linux x64 binaries, whatever machine this is run from.
(cd build/sync && npm install --omit=dev --no-audit --no-fund --os=linux --cpu=x64 --silent)
