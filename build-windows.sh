#!/bin/sh
# Makes dist/grads.exe, on Linux. It is one file that needs nothing else, only
# ffmpeg.exe next to it (or in PATH) for films. AETHER says where the
# repository of the language is. Needs zig, cmake, ninja, curl and a C compiler.
set -e
cd "$(dirname "$0")"
. tools/aether.sh
mkdir -p dist
CC="$("$windows")"
(cd windows && zig rc /:auto-includes none grads.rc ../build/grads.res)
# The icon, and what Windows wants to know about the program
export CC AETHER_LINK="$PWD/build/grads.res"
"$aetherc" build . --target windows -o dist/grads.exe
ls -l dist/grads.exe
