#!/bin/sh
# Builds Grads and adds it to the apps of the desktop, for this user.
# AETHER says where the language is, see tools/aether.sh.
set -e
cd "$(dirname "$0")"
. tools/aether.sh
mkdir -p ~/.local/bin ~/.local/share/applications ~/.local/share/icons/hicolor/scalable/apps
# A new file, because the old one may be running
"$aetherc" build . -o ~/.local/bin/grads.new
mv ~/.local/bin/grads.new ~/.local/bin/grads
cp icon.svg ~/.local/share/icons/hicolor/scalable/apps/grads.svg
sed "s|HOME|$HOME|" grads.desktop > ~/.local/share/applications/grads.desktop
echo "Installed: ~/.local/bin/grads"
