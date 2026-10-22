#!/usr/bin/env bash
# Builds the Linux desktop app WITHOUT any extra packaging tool, from the Electron distribution in node_modules:
#   release/algovault-desktop-<ver>-linux-x64/        runnable folder (./algovault)
#   release/algovault-desktop-<ver>-linux-x64.tar.gz  the same, as a tarball
#   release/algovault_<ver>_amd64.deb                 installable package (sudo apt install ./algovault_<ver>_amd64.deb)
# Layout inside: <app>/resources/app (the Electron shell), resources/service (UI + local service + catalog),
# resources/runtime/node (a Node >= 22.13 used to run the service, because the code sandbox needs a plain node binary).
set -eu
cd "$(dirname "$0")/.."
VER=$(node -p "require('./package.json').version")
ELECTRON_DIST="node_modules/electron/dist"
[ -x "$ELECTRON_DIST/electron" ] || { echo "Electron binary missing. Run: node node_modules/electron/install.js" >&2; exit 1; }
NAME="algovault-desktop-$VER-linux-x64"; OUT="release/$NAME"
rm -rf "$OUT"; mkdir -p "$OUT"
pnpm -s build
cp -r "$ELECTRON_DIST/." "$OUT/"
mv "$OUT/electron" "$OUT/algovault-bin"
rm -f "$OUT/resources/default_app.asar" "$OUT/LICENSES.chromium.html" 
mkdir -p "$OUT/resources/app" "$OUT/resources/service/node_modules" "$OUT/resources/service/catalog/generated" "$OUT/resources/runtime"
cp desktop/main.cjs desktop/service.cjs desktop/launch.cjs "$OUT/resources/app/"
printf '{ "name": "algovault-desktop", "version": "%s", "main": "main.cjs", "description": "AlgoVault desktop" }\n' "$VER" > "$OUT/resources/app/package.json"
cp -r dist "$OUT/resources/service/dist"
cp -r server shared "$OUT/resources/service/"
cp catalog/problems.ts "$OUT/resources/service/catalog/"; cp catalog/generated/content.json "$OUT/resources/service/catalog/generated/"
cp package.json "$OUT/resources/service/"
cp -rL node_modules/typescript "$OUT/resources/service/node_modules/typescript"
cp "$(readlink -f "$(command -v node)")" "$OUT/resources/runtime/node"
cp packaging/algovault.svg "$OUT/algovault.svg"
# `algovault` is a small launcher (see desktop/launch.cjs): it starts the app and retries with --no-sandbox if Chromium cannot sandbox itself
cat > "$OUT/algovault" <<'LAUNCH'
#!/bin/sh
HERE="$(dirname "$(readlink -f "$0")")"
exec "$HERE/resources/runtime/node" "$HERE/resources/app/launch.cjs" "$@"
LAUNCH
chmod +x "$OUT/algovault"
cat > "$OUT/algovault.desktop" <<DESK
[Desktop Entry]
Type=Application
Name=AlgoVault
Comment=Offline algorithm training laboratory
Exec=algovault %U
Icon=algovault
Categories=Development;Education;
Terminal=false
StartupWMClass=AlgoVault
DESK
tar -C release -czf "release/$NAME.tar.gz" "$NAME"
echo "folder:  $OUT  ($(du -sh "$OUT" | cut -f1))"; ls -lh "release/$NAME.tar.gz"

# ---- .deb (no root needed to build it) ----
if command -v dpkg-deb >/dev/null; then
  D="release/deb-staging"; rm -rf "$D"; mkdir -p "$D/DEBIAN" "$D/opt/algovault" "$D/usr/bin" "$D/usr/share/applications" "$D/usr/share/icons/hicolor/scalable/apps"
  cp -r "$OUT/." "$D/opt/algovault/"
  ln -s /opt/algovault/algovault "$D/usr/bin/algovault" # the launcher script (resolves its own path through the symlink)
  cp "$OUT/algovault.desktop" "$D/usr/share/applications/algovault.desktop"; cp packaging/algovault.svg "$D/usr/share/icons/hicolor/scalable/apps/algovault.svg"
  SIZE=$(du -sk "$D/opt" | cut -f1)
  cat > "$D/DEBIAN/control" <<CTRL
Package: algovault
Version: $VER
Section: devel
Priority: optional
Architecture: amd64
Installed-Size: $SIZE
Depends: bubblewrap, libgtk-3-0t64 | libgtk-3-0, libnss3, libasound2t64 | libasound2, libxss1, libxtst6, xdg-utils
Maintainer: AlgoVault <noreply@example.invalid>
Description: Offline algorithm training laboratory
 Practice data structures and algorithms with local code execution (sandboxed with bubblewrap),
 a step-by-step visualizer, a coach, spaced repetition and more. Works without internet access.
CTRL
  cat > "$D/DEBIAN/postinst" <<'POST'
#!/bin/sh
# The launcher falls back to --no-sandbox only if Chromium cannot create its sandbox on this system.
chmod 0755 /opt/algovault/algovault /opt/algovault/algovault-bin 2>/dev/null || true
exit 0
POST
  chmod 0755 "$D/DEBIAN/postinst"
  dpkg-deb --root-owner-group --build "$D" "release/algovault_${VER}_amd64.deb" >/dev/null
  rm -rf "$D"; ls -lh "release/algovault_${VER}_amd64.deb"
else echo "dpkg-deb not found: skipped the .deb"; fi
