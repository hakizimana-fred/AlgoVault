#!/usr/bin/env bash
# Builds dist/release/algovault-<version>-linux-x64.tar.gz: UI bundle + service + catalog + bundled Node runtime.
set -eu
cd "$(dirname "$0")/.."
VER=$(node -p "require('./package.json').version")
OUT="release/algovault-$VER-linux-x64"
rm -rf "$OUT" && mkdir -p "$OUT/app/node_modules" "$OUT/runtime" "$OUT/bin"
pnpm -s build
cp -r dist "$OUT/app/dist"
cp -r server shared "$OUT/app/"
mkdir -p "$OUT/app/catalog/generated" && cp catalog/problems.ts "$OUT/app/catalog/" && cp catalog/generated/content.json "$OUT/app/catalog/generated/"
cp package.json "$OUT/app/"
cp -rL node_modules/typescript "$OUT/app/node_modules/typescript"
cp "$(readlink -f "$(command -v node)")" "$OUT/runtime/node"
cp packaging/algovault "$OUT/bin/algovault"; cp packaging/install.sh packaging/algovault.svg "$OUT/"
cp docs/INSTALL.md "$OUT/README.md"
chmod +x "$OUT/bin/algovault" "$OUT/install.sh"
tar -C release -czf "release/algovault-$VER-linux-x64.tar.gz" "algovault-$VER-linux-x64"
ls -lh "release/algovault-$VER-linux-x64.tar.gz"
