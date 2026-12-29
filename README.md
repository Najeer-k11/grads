# Grads

A studio for gradients and backgrounds, as an app for Linux and Windows. It is
written in [AETHER](https://github.com/Najeer-k11/aether-lang) and follows the
idea of Pryzm Studio; its shaders, colors and presets are its own.

[![Test](https://github.com/Najeer-k11/grads/actions/workflows/test.yml/badge.svg)](https://github.com/Najeer-k11/grads/actions/workflows/test.yml)
[![Written in AETHER](https://img.shields.io/badge/written_in-AETHER-2B8CA3)](https://github.com/Najeer-k11/aether-lang)

![The studio: presets on the left, the picture in the middle, its settings on the right](docs/colors.jpg)

| Effects on top of each other | Any color |
|---|---|
| ![Light rays behind fluted glass, in blue](docs/effects.jpg) | ![The color picker, open over a violet and teal gradient](docs/picker.jpg) |

On Windows and on Linux desktops with titles, Grads draws the title of its
window itself:

![Grads on Windows, with its own buttons at the top right](docs/windows.jpg)

## Get it

[Download it](https://github.com/Najeer-k11/grads/releases/latest): `grads.exe`
for Windows, or the archive for Linux, which goes into `~/.local`:

    tar xzf grads-linux-x86_64.tar.gz -C ~/.local --strip-components=1

## Build it

    git clone https://github.com/Najeer-k11/aether-lang
    git clone https://github.com/Najeer-k11/grads
    cd grads

### For Linux

    ./install.sh          builds it and adds it to your apps
    grads                 the window
    grads --check         clicks through itself, and says what works
    grads --measure       uses itself, and says how smooth that was
    grads --render a.look out.png 3840 2160
    grads --render a.look out.mp4 1920 1080 8

Instead of the repository of AETHER, a
[release](https://github.com/Najeer-k11/aether-lang/releases) from 0.2.0 on is
enough: `$AETHER` says where it is unpacked. Then the compiler doesn't have to
be built first. Needed besides that: a C compiler, SDL3, `ffmpeg` for films and
photos, `zenity` for choosing a photo, `wl-clipboard` for pasting one.

### For Windows

    ./build-windows.sh    makes dist/grads.exe, on Linux

That is one file, and Windows 10 or 11 with Direct3D 12 is all it needs. For
films, and for WebP and AVIF photos, put `ffmpeg.exe` next to it or in the
PATH; `winget install ffmpeg` does that. Looks are in `%LOCALAPPDATA%\Grads`,
pictures and films in `Pictures\Grads` and `Videos\Grads`. With `GRADS_HOME`
set, all of it goes there. The program isn't signed, so Windows may warn about
it the first time.

The script needs zig, cmake, ninja, curl and a C compiler. It puts SDL3,
FreeType, HarfBuzz and FriBidi into the program; FriBidi has the LGPL 2.1.

## What it does

- 78 presets in 13 groups: gradients, patterns, light, glass, optics, blobs,
  waves, pixelate, dither, halftone, plaid, ASCII and grain. They can be combined.
- 114 settings, with undo. A double click on a slider resets it.
- Up to 8 colors: click the bar to add one, drag it, type it or pick it.
- Animations that loop without a seam.
- PNG up to 8K; MP4, WebM and AV1 up to 4K.
- Your own photo as the base.
- Saved looks, which are small text files in `~/.local/share/grads/looks`.
- It opens with the look that was there when it closed.
- The title of the window is a part of the app: drag the bars at the top.

| Key | |
|---|---|
| Space | animate |
| R | random look |
| Ctrl+Z, Ctrl+Shift+Z | undo, redo; in My work, bring back a deleted look |
| Ctrl+S, Ctrl+E | save, export |
| Ctrl+C, Ctrl+V | copy the look as text; paste a look or a photo |
| Ctrl+O | choose a photo |
| Tab | hide the panels |
| F12 | how long frames take |
| Ctrl+Q | quit |

## What it doesn't do

The site's Lab, Flow, Inspiration and accounts aren't here. Photos can't be
dragged into the window, because `std.ui` doesn't have drops yet.

## Inside

`tools/make.py` has the table of all settings; it writes `src/params.ae`,
`src/shaders.ae` and `shaders/params.glsl`. The effects are in
`shaders/look.frag`. `engine.ae` runs them, `work.ae` does that on other
threads, and `app.ae` is the window, which never waits for them. `system.ae`
has what Linux does differently from Windows, and `system.windows.ae` the same
for Windows; `shaders.windows.ae` has the shaders for Direct3D 12.

## Tests

GitHub builds both versions for each change. On Linux and on Windows, Grads
then clicks through itself, exports a film and closes in the middle of another
one. `tools/title.sh` moves the window by its own title, and
`tools/window.ps1` opens the real window on Windows.

## License

[MIT](LICENSE). `grads.exe` also contains SDL3 (zlib), FreeType (FTL),
HarfBuzz (MIT) and FriBidi (LGPL 2.1), which `build-windows.sh` builds from
their sources.
