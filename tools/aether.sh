# Finds AETHER for install.sh and build-windows.sh: sets `aetherc`, and
# `windows` for the script that prepares things for Windows. AETHER can be
# where a release is unpacked, or a copy of the repository.
for place in ../aether ../aether-lang ../langE ~/.local; do
    [ -n "$AETHER" ] || { [ ! -d $place/lib/aether ] && [ ! -d $place/bootstrap ]; } || AETHER="$(cd $place && pwd)"
done
mkdir -p build
if [ -d "$AETHER/bootstrap" ]; then
    export AETHER_LIBRARY="$AETHER/compiler/std"
    aetherc=build/aetherc windows="$AETHER/tools/windows.sh"
    if [ ! -f $aetherc ] || [ "$AETHER/bootstrap/aetherc.c" -nt $aetherc ]; then
        echo "Building the compiler"
        cc -std=gnu2x -O1 -fwrapv -fno-strict-aliasing -w -o $aetherc "$AETHER/bootstrap/aetherc.c" -lm
    fi
elif [ -x "$AETHER/bin/aetherc" ]; then
    aetherc="$AETHER/bin/aetherc" windows="$AETHER/share/aether/windows.sh"
else
    echo "AETHER isn't there. It is on https://github.com/Najeer-k11/aether-lang/releases"; exit 1
fi
