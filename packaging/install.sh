#!/usr/bin/env bash
# Installs AlgoVault for the current user (no sudo). Your data in ~/.local/share/algovault is never touched.
set -eu
HERE="$(cd "$(dirname "$0")" && pwd)"
PREFIX="${ALGOVAULT_PREFIX:-$HOME/.local}"
DEST="$PREFIX/share/algovault-app"
if [ "${1:-}" = "--uninstall" ]; then
  rm -rf "$DEST" "$PREFIX/bin/algovault" "$PREFIX/share/applications/algovault.desktop" "$PREFIX/share/icons/hicolor/scalable/apps/algovault.svg"
  echo "Uninstalled. Your data folder was left in place."; exit 0
fi
mkdir -p "$DEST" "$PREFIX/bin" "$PREFIX/share/applications" "$PREFIX/share/icons/hicolor/scalable/apps"
rm -rf "$DEST/app" "$DEST/runtime" "$DEST/bin"
cp -a "$HERE/app" "$HERE/runtime" "$HERE/bin" "$DEST/"
ln -sf "$DEST/bin/algovault" "$PREFIX/bin/algovault"
cp "$HERE/algovault.svg" "$PREFIX/share/icons/hicolor/scalable/apps/algovault.svg"
cat > "$PREFIX/share/applications/algovault.desktop" <<DESK
[Desktop Entry]
Type=Application
Name=AlgoVault
Comment=Offline coding practice
Exec=$DEST/bin/algovault
Icon=algovault
Terminal=false
Categories=Development;Education;
DESK
echo "Installed to $DEST"; echo "Run: algovault   (make sure $PREFIX/bin is on your PATH)"
