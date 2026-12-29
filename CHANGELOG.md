# Changes

## 0.1.0 (2026-12-29)

The first release.

| | |
|---|---|
| `grads.exe` | for Windows 10 and 11, one file that needs no installation |
| `grads-linux-x86_64.tar.gz` | for Linux, needs SDL 3.4 or newer, as in Ubuntu 26.04 and Arch |

- **Windows:** needs Direct3D 12. The program isn't signed, so Windows may warn about it the first time.
- **Linux:** `tar xzf grads-linux-x86_64.tar.gz -C ~/.local --strip-components=1` adds it to your apps. It needs a graphics driver with Vulkan.
- **Films**, and WebP and AVIF photos, need `ffmpeg`: next to `grads.exe` or in the PATH.

`grads.exe` contains SDL3 (zlib), FreeType (FTL), HarfBuzz (MIT) and FriBidi (LGPL 2.1). `build-windows.sh` builds them from their sources.
