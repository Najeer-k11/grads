#!/bin/sh
# Makes dist/grads.exe, on Linux. It is one file that needs nothing else, only
# ffmpeg.exe next to it (or in PATH) for films. AETHER says where the
# repository of the language is. Needs zig, cmake, ninja, curl and a C compiler.
set -e
cd "$(dirname "$0")"
for place in ../aether-lang ../langE; do [ -n "$AETHER" ] || [ ! -d $place ] || AETHER="$(cd $place && pwd)"; done
[ -n "$AETHER" ] || { echo "AETHER has to say where aether-lang is"; exit 1; }
export AETHER_LIBRARY="$AETHER/compiler/std"
mkdir -p build dist
cc -std=gnu2x -O1 -fwrapv -fno-strict-aliasing -w -o build/aetherc "$AETHER/bootstrap/aetherc.c" -lm
CC="$("$AETHER/tools/windows.sh")"
(cd windows && zig rc /:auto-includes none grads.rc ../build/grads.res)
# The icon, and what Windows wants to know about the program
export CC AETHER_LINK="$PWD/build/grads.res"
build/aetherc build . --target windows -o dist/grads.exe
ls -l dist/grads.exe
