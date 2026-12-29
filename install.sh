#!/bin/sh
# Builds Grads and adds it to the apps of the desktop, for this user.
# AETHER says where the repository of the language is.
set -e
cd "$(dirname "$0")"
for place in ../aether-lang ../langE; do [ -n "$AETHER" ] || [ ! -d $place ] || AETHER="$(cd $place && pwd)"; done
[ -n "$AETHER" ] || { echo "AETHER has to say where aether-lang is"; exit 1; }
export AETHER_LIBRARY="$AETHER/compiler/std"
mkdir -p build ~/.local/bin ~/.local/share/applications ~/.local/share/icons/hicolor/scalable/apps
cc -std=gnu2x -O1 -fwrapv -fno-strict-aliasing -w -o build/aetherc "$AETHER/bootstrap/aetherc.c" -lm
# A new file, because the old one may be running
build/aetherc build . -o ~/.local/bin/grads.new
mv ~/.local/bin/grads.new ~/.local/bin/grads
cp icon.svg ~/.local/share/icons/hicolor/scalable/apps/grads.svg
sed "s|HOME|$HOME|" grads.desktop > ~/.local/share/applications/grads.desktop
echo "Installed: ~/.local/bin/grads"
