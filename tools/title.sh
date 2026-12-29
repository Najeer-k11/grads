#!/bin/sh
# Uses the title that Grads draws itself, on a desktop that only exists in
# memory: tools/title.sh grads picture.png. Needs Xvfb, openbox, xdotool and
# ImageMagick.
set -e
export DISPLAY=:77 SDL_VIDEODRIVER=x11 XDG_CURRENT_DESKTOP=GNOME
Xvfb $DISPLAY -screen 0 1700x1000x24 >/dev/null 2>&1 & server=$!
trap 'kill $app $desktop $server 2>/dev/null || true' EXIT
sleep 2; openbox >/dev/null 2>&1 & desktop=$!
sleep 1; "$1" docs/sunset.look & app=$!
window=$(timeout 60 xdotool search --sync --onlyvisible --name '^Grads$' | head -1)
sleep 15
place() { eval "$(xdotool getwindowgeometry --shell "$window")"; echo "$1: $X,$Y ${WIDTH}x$HEIGHT"; }
import -window "$window" "$2"
place start; x=$X y=$Y wide=$WIDTH

# Between the shapes and "Share" there is nothing to click on.
xdotool mousemove $((X + 640)) $((Y + 20)) mousedown 1; sleep 0.5
for n in 1 2 3 4 5; do xdotool mousemove_relative -- 12 8; sleep 0.1; done
xdotool mouseup 1; sleep 2; place "moved by its title"
[ "$X" != "$x" ] && [ "$Y" != "$y" ] || { echo "it didn't move"; exit 1; }

# The buttons: larger, back, and close
xdotool mousemove $((X + WIDTH - 66)) $((Y + 33)) sleep 0.5 click 1; sleep 3; place larger
[ "$WIDTH" -gt "$wide" ] || { echo "it didn't get larger"; exit 1; }
xdotool mousemove $((X + WIDTH - 66)) $((Y + 33)) sleep 0.5 click 1; sleep 3; place back
[ "$WIDTH" = "$wide" ] || { echo "it didn't get its size back"; exit 1; }
xdotool mousemove $((X + WIDTH - 30)) $((Y + 33)) sleep 0.5 click 1; sleep 4
if kill -0 $app 2>/dev/null; then echo "it didn't close"; exit 1; fi
echo "the title works"
