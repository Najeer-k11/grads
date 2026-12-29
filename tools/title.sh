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
# Like a finger, which stays down for a moment. The desktop needs that to see
# where a push on the title ends.
click() { xdotool mousemove $1 $2; sleep 0.5; push; }
push() { xdotool mousedown 1; sleep 0.08; xdotool mouseup 1; }
place() { eval "$(xdotool getwindowgeometry --shell "$window")"; echo "$1: $X,$Y ${WIDTH}x$HEIGHT"; }
import -window "$window" "$2"
place start; x=$X y=$Y wide=$WIDTH

# Next to "Effects" there is nothing to click on.
xdotool mousemove $((X + 320)) $((Y + 20)) mousedown 1; sleep 0.5
for n in 1 2 3 4 5; do xdotool mousemove_relative -- 12 8; sleep 0.1; done
xdotool mouseup 1; sleep 2; place "moved by its title"
[ "$X" != "$x" ] && [ "$Y" != "$y" ] || { echo "it didn't move"; exit 1; }

# Two clicks make it as large as the screen, and two more bring it back.
for size in larger back; do
    click $((X + 320)) $((Y + 20)); sleep 0.08; push; sleep 3; place "$size, with two clicks"
    if [ $size = larger ]; then [ "$WIDTH" -gt "$wide" ]; else [ "$WIDTH" = "$wide" ]; fi || { echo "two clicks don't work"; exit 1; }
done

# The buttons: larger, back, and close
click $((X + WIDTH - 66)) $((Y + 33)); sleep 3; place larger
[ "$WIDTH" -gt "$wide" ] || { echo "it didn't get larger"; exit 1; }
click $((X + WIDTH - 66)) $((Y + 33)); sleep 3; place back
[ "$WIDTH" = "$wide" ] || { echo "it didn't get its size back"; exit 1; }
click $((X + WIDTH - 30)) $((Y + 33)); sleep 4
if kill -0 $app 2>/dev/null; then echo "it didn't close"; exit 1; fi
echo "the title works"
