"""Writes the parts of the source that are made from others:

    src/params.ae    the table of all settings, from SECTIONS below
    src/shaders.ae   the compiled shaders, from shaders/*.vert and *.frag, and
                     src/shaders.windows.ae, which has them for Direct3D 12
    src/letters.ae   the letters of the ASCII effect, from a font

Only needed after a change to one of these. Needs glslc, spirv-cross and
dxc (SPIRV_CROSS and DXC can say where those are), and Pillow, numpy and scipy
for the letters:

    python3 tools/make.py            # the settings and the shaders
    python3 tools/make.py --letters  # the letters too
"""
import os
import pathlib
import struct
import subprocess
import sys
import tempfile

root = pathlib.Path(__file__).resolve().parent.parent

BLENDS = "Normal|Multiply|Screen|Overlay|Soft light|Hard light|Color|Difference|Exclusion"

# A setting is (Name, label, kind, ...). `when` says when it can be seen: a list
# of (other setting, the values that it may have).
def slide(name, label, low, high, start, digits=2, when=()):
    return (name, label, "Slide", low, high, start, digits, "", when)
def switch(name, label="Enable", start=0, when=()):
    return (name, label, "Switch", 0, 1, start, 0, "", when)
def choice(name, label, options, start=0, when=()):
    return (name, label, "Choice", 0, options.count("|"), start, 0, options, when)
def ink(name, label, start, when=()):
    return (name, label, "Ink", 0, 0xFFFFFF, start, 0, "", when)

def on(name): return ((name, (1,)),)

SECTIONS = [
    ("Image", "A photo as the base; the gradient lies over it.", [
        slide("ImageOver", "Gradient", 0, 1, 0.6),
        choice("ImageBlend", "Blend", BLENDS, 4),
        slide("ImageZoom", "Zoom", 1, 4, 1),
        slide("ImageX", "Move X", 0, 1, 0.5),
        slide("ImageY", "Move Y", 0, 1, 0.5),
    ]),
    ("Pattern", "Layout cuts the picture into tiles. Tile draws small shapes over it.", [
        switch("PatternOn"),
        choice("PatternStyle", "Style", "Layout|Tile", 0, on("PatternOn")),
        ink("PatternInk", "Color", 0x000000, on("PatternOn")),
        choice("PatternLayout", "Layout", "Bento grid|Rounded grid|Mosaic|Circle grid", 1, on("PatternOn") + (("PatternStyle", (0,)),)),
        slide("PatternColumns", "Columns", 3, 12, 5, 0, on("PatternOn") + (("PatternStyle", (0,)),)),
        slide("PatternRows", "Rows", 3, 14, 5, 0, on("PatternOn") + (("PatternStyle", (0,)),)),
        slide("PatternGap", "Gap", 0, 40, 5, 0, on("PatternOn") + (("PatternStyle", (0,)),)),
        slide("PatternCorner", "Corners", 0, 50, 40, 0, on("PatternOn") + (("PatternStyle", (0,)), ("PatternLayout", (0, 1, 2)))),
        choice("PatternFamily", "Family", "Geometric|Organic|Memphis", 0, on("PatternOn") + (("PatternStyle", (1,)),)),
        choice("PatternGeometric", "Type", "Dots|Grid / lines|Checkerboard|Triangles|Diagonal stripes|Concentric rings", 0, on("PatternOn") + (("PatternStyle", (1,)), ("PatternFamily", (0,)))),
        choice("PatternOrganic", "Type", "Scattered shapes|Waves|Blobs|Squiggles", 0, on("PatternOn") + (("PatternStyle", (1,)), ("PatternFamily", (1,)))),
        choice("PatternMemphis", "Type", "Memphis mix|Confetti|Terrazzo", 0, on("PatternOn") + (("PatternStyle", (1,)), ("PatternFamily", (2,)))),
        slide("PatternScale", "Scale", 2, 32, 6, 0, on("PatternOn") + (("PatternStyle", (1,)),)),
        slide("PatternSpacing", "Spacing", 12, 120, 36, 0, on("PatternOn") + (("PatternStyle", (1,)),)),
        slide("PatternTurn", "Rotation", 0, 360, 20, 0, on("PatternOn") + (("PatternStyle", (1,)),)),
        switch("PatternStroke", "Stroke", 0, on("PatternOn") + (("PatternStyle", (1,)),)),
        slide("PatternWidth", "Width", 0.5, 8, 1.5, 1, on("PatternOn") + (("PatternStyle", (1,)), ("PatternStroke", (1,)))),
    ]),
    ("Gradient", "", [
        choice("Shape", "Shape", "Linear|Radial|Conic|Mesh|Warped Field|Twin Radial", 0),
        slide("Angle", "Angle", 0, 360, 220, 0, (("Shape", (0,)),)),
        slide("CenterX", "Center X", 0, 1, 0.5, 2, (("Shape", (1, 2, 5)),)),
        slide("CenterY", "Center Y", 0, 1, 0.5, 2, (("Shape", (1, 2, 5)),)),
        slide("Warp", "Warp", 0, 2, 0.3),
        slide("Flow", "Flow", 0, 1, 0),
        slide("Scale", "Scale", 0.4, 4, 1.3),
        slide("Detail", "Detail", 0, 6, 1, 0),
        slide("Contrast", "Contrast", 0.5, 3, 1.1),
        slide("Seed", "Variation", 0, 99, 7, 0),
    ]),
    ("Optics", "", [
        slide("Softness", "Softness", 0, 1, 0),
        slide("Aberration", "Aberration", 0, 1, 0),
    ]),
    ("Light", "Glow, rays, a holographic sheen, and caustics.", [
        choice("LightMode", "Mode", "None|Glow|Light rays|Iridescence|Caustics", 0),
        slide("LightAmount", "Intensity", 0, 1, 0.6, 2, (("LightMode", (1, 2, 3, 4)),)),
        slide("LightRadius", "Radius", 0, 1, 0.5, 2, (("LightMode", (1,)),)),
        slide("LightDensity", "Density", 0, 1, 0.5, 2, (("LightMode", (2,)),)),
        slide("LightBands", "Bands", 0, 1, 0.5, 2, (("LightMode", (3,)),)),
        slide("LightScale", "Scale", 0, 1, 0.5, 2, (("LightMode", (4,)),)),
        slide("LightX", "Source X", 0, 1, 0.5, 2, (("LightMode", (1, 2)),)),
        slide("LightY", "Source Y", 0, 1, 0.3, 2, (("LightMode", (1, 2)),)),
    ]),
    ("Waves", "Rings around a point. Displace moves the picture itself, a photo too.", [
        switch("WavesOn"),
        slide("WavesPush", "Displace", 0, 1, 0),
        slide("WavesOften", "Frequency", 0, 1, 0.5),
        slide("WavesSharp", "Sharpness", 0, 1, 0.5),
        slide("WavesPhase", "Phase", 0, 1, 0),
        slide("WavesFade", "Falloff", 0, 1, 0.35),
        slide("WavesX", "Origin X", 0, 1, 0.5),
        slide("WavesY", "Origin Y", 0, 1, 0.5),
    ]),
    ("Blobs", "Soft fields that add up where they meet. Drift moves them while Animate is on.", [
        switch("BlobsOn"),
        choice("BlobsLayout", "Layout", "Scatter|Particles", 0, on("BlobsOn")),
        slide("BlobsCount", "Count", 1, 8, 3, 0, on("BlobsOn") + (("BlobsLayout", (0,)),)),
        slide("BlobsDensity", "Density", 0, 1, 0.45, 2, on("BlobsOn") + (("BlobsLayout", (1,)),)),
        choice("BlobsShape", "Shape", "Circle|Squircle|Diamond|Organic", 0, on("BlobsOn")),
        slide("BlobsSize", "Size", 0.05, 1, 0.32, 2, on("BlobsOn")),
        slide("BlobsSpread", "Spread", 0, 1, 0.45, 2, on("BlobsOn") + (("BlobsLayout", (0,)),)),
        slide("BlobsSoft", "Softness", 0, 1, 0.55, 2, on("BlobsOn")),
        slide("BlobsMerge", "Merge", 0, 1, 0.8, 2, on("BlobsOn")),
        slide("BlobsBlend", "Blend", 0, 1, 1, 2, on("BlobsOn")),
        slide("BlobsDrift", "Drift", 0, 1, 0, 2, on("BlobsOn")),
        slide("BlobsSeed", "Variation", 0, 99, 3, 0, on("BlobsOn")),
    ]),
    ("Glass", "", [
        choice("GlassMode", "Mode", "None|Fluted Glass|Glass Mosaic|Ripple Glass|Frosted Glass", 0),
        slide("GlassAmount", "Amount", 0, 1, 0.55, 2, (("GlassMode", (1, 2, 3, 4)),)),
        slide("GlassStrips", "Strips", 2, 40, 18, 0, (("GlassMode", (1,)),)),
        slide("GlassCells", "Cells", 3, 60, 18, 0, (("GlassMode", (2,)),)),
        slide("GlassRings", "Rings", 4, 60, 14, 0, (("GlassMode", (3,)),)),
        slide("GlassScale", "Scale", 2, 40, 12, 0, (("GlassMode", (4,)),)),
        slide("GlassBumps", "Bumpiness", 0, 1, 0.5, 2, (("GlassMode", (4,)),)),
        slide("GlassShadow", "Shadows", 0, 1, 0.3, 2, (("GlassMode", (1, 2, 3)),)),
        slide("GlassShine", "Highlights", 0, 1, 0.12, 2, (("GlassMode", (1, 2, 3)),)),
        slide("GlassX", "Origin X", 0, 1, 0.5, 2, (("GlassMode", (3,)),)),
        slide("GlassY", "Origin Y", 0, 1, 0.5, 2, (("GlassMode", (3,)),)),
        slide("GlassPhase", "Phase", 0, 1, 0, 2, (("GlassMode", (3,)),)),
        slide("GlassFade", "Falloff", 0, 1, 0.35, 2, (("GlassMode", (3,)),)),
    ]),
    ("Pixelate", "", [
        switch("PixelOn"),
        slide("PixelSize", "Size", 8, 400, 64, 0, on("PixelOn")),
    ]),
    ("Dither", "Fewer colors, with ordered, white or blue noise between them.", [
        switch("DitherOn"),
        choice("DitherKind", "Algorithm", "Ordered|White noise|Blue noise", 0, on("DitherOn")),
        slide("DitherScale", "Pattern scale", 1, 12, 4, 0, on("DitherOn")),
        slide("DitherLevels", "Color levels", 2, 16, 4, 0, on("DitherOn")),
        slide("DitherAmount", "Strength", 0, 1, 1, 2, on("DitherOn")),
    ]),
    ("Halftone", "A grid of dots, as in print. How bright it is decides how large they are.", [
        switch("HalftoneOn"),
        choice("HalftoneStyle", "Style", "Dots|Rings|Dots + squares|Uniform grid|Triangles|Rhombus", 0, on("HalftoneOn")),
        slide("HalftoneCell", "Cell size", 4, 200, 50, 0, on("HalftoneOn")),
        slide("HalftoneDot", "Dot scale", 0.2, 1, 1, 2, on("HalftoneOn")),
        switch("HalftoneStagger", "Stagger rows", 0, on("HalftoneOn")),
        slide("HalftonePaper", "Paper", 0, 1, 0.2, 2, on("HalftoneOn")),
        ink("HalftoneInk", "Paper color", 0xFFFFFF, on("HalftoneOn")),
        slide("HalftoneEmboss", "Emboss", 0, 1, 0, 2, on("HalftoneOn")),
    ]),
    ("Plaid", "Woven bands, tinted by the picture below them.", [
        switch("PlaidOn"),
        slide("PlaidColumn", "Column size", 4, 200, 48, 0, on("PlaidOn")),
        slide("PlaidRow", "Row size", 4, 200, 48, 0, on("PlaidOn")),
        slide("PlaidAcross", "Columns", 0, 1, 0.55, 2, on("PlaidOn")),
        slide("PlaidDown", "Rows", 0, 1, 0.55, 2, on("PlaidOn")),
        slide("PlaidBand", "Band width", 0.02, 1, 1, 2, on("PlaidOn")),
        slide("PlaidAngle", "Angle", 0, 180, 0, 0, on("PlaidOn")),
        slide("PlaidPaper", "Paper", 0, 1, 0.7, 2, on("PlaidOn")),
        choice("PlaidBlend", "Blend mode", BLENDS, 1, on("PlaidOn")),
    ]),
    ("ASCII", "Turns brightness into letters or signs, like art in a terminal.", [
        switch("AsciiOn"),
        choice("AsciiStyle", "Style", "Characters|Blocks|Dots|Lines|Cross|Diagonal", 0, on("AsciiOn")),
        slide("AsciiSize", "Size", 4, 72, 14, 0, on("AsciiOn")),
        slide("AsciiHigh", "Cell height", 1, 2.5, 1.85, 2, on("AsciiOn")),
        slide("AsciiLight", "Exposure", 0.25, 2.5, 1, 2, on("AsciiOn")),
        slide("AsciiFill", "Fill", 0, 1.5, 1, 2, on("AsciiOn")),
        slide("AsciiDensity", "Density", 2, 64, 64, 0, on("AsciiOn")),
        slide("AsciiScatter", "Scatter", 0, 1, 0, 2, on("AsciiOn")),
        slide("AsciiBehind", "Background", 0, 1, 0.2, 2, on("AsciiOn")),
        slide("AsciiAmount", "Opacity", 0, 1, 1, 2, on("AsciiOn")),
        choice("AsciiBlend", "Blending", "Normal|Screen|Add", 0, on("AsciiOn")),
    ]),
    ("Grain", "", [
        switch("GrainOn", "Enable", 1),
        slide("GrainAmount", "Amount", 0, 0.3, 0.1, 2, on("GrainOn")),
        slide("GrainSize", "Size", 0.5, 3, 1, 2, on("GrainOn")),
        choice("GrainBlend", "Blend", "Additive|Overlay|Soft light|Multiply|Screen|Difference|Exclusion", 0, on("GrainOn")),
    ]),
]

number = {}
for _, _, items in SECTIONS:
    for item in items:
        number[item[0]] = len(number)
blocks = (len(number) + 3) // 4


def write_params():
    out = "// Made by tools/make.py, where the table of all settings is.\n\n"
    out += "export type Kind = Slide | Switch | Choice | Ink\nKind can Eq, Copy, Debug\n\n"
    out += ("// `rules` says when a setting can be seen: pairs of another setting and the\n"
            "// values that it may have, one bit for each. Bits of 0 mean that there is no rule.\n")
    out += ("export type Param {\n    export kind: Kind, export low: f32, export high: f32, export start: f32, export digits: u32\n"
            "    export rules: [(usize, u32); 3]\n} can Copy\n\n")
    out += "export type Section { export first: usize, export end: usize } can Copy\n\n"
    for name, n in number.items():
        out += f"export const {name}: usize = {n}\n"
    out += f"\nexport const Count: usize = {len(number)}\n// In blocks of four, as the shader reads them\nexport const Blocks: usize = {blocks}\n\n"
    def texts(name, list_):
        return f"export const {name}: [str; {len(list_)}] = [\n    " + ",\n    ".join(f'"{t}"' for t in list_) + "\n]\n\n"
    rows, first = [], 0
    for name, about, items in SECTIONS:
        rows.append(f"Section({first}, {first + len(items)})")
        first += len(items)
    out += f"export const Sections: [Section; {len(SECTIONS)}] = [{', '.join(rows)}]\n"
    out += texts("SectionNames", [s[0] for s in SECTIONS]) + texts("Abouts", [s[1] for s in SECTIONS])
    every = [item for s in SECTIONS for item in s[2]]
    out += texts("Keys", [i[0] for i in every]) + texts("Labels", [i[1] for i in every]) + texts("Options", [i[7] for i in every])
    for n, (name, _, _) in enumerate(SECTIONS):
        out += f"export const {name.title()}Section: usize = {n}\n"
    out += f"\nexport const Params: [Param; {len(number)}] = [\n"
    rows = []
    for _, _, items in SECTIONS:
        for name, label, kind, low, high, start, digits, options, when in items:
            rules = [(number[o], sum(1 << v for v in values)) for o, values in when]
            assert len(rules) <= 3, name
            rules += [(0, 0)] * (3 - len(rules))
            rules = ", ".join(f"({a}, {b})" for a, b in rules)
            rows.append(f'    Param(Kind.{kind}, {float(low)}, {float(high)}, {float(start)}, {digits}, [{rules}])')
    out += ",\n".join(rows) + "\n]\n"
    (root / "src/params.ae").write_text(out)


def words_of(name, data):
    """A function that gives all of it. A C compiler can need minutes for one
    long list, so there are many short ones, each in a function of its own."""
    data += b"\0" * (-len(data) % 4)
    words, short = struct.unpack(f"<{len(data) // 4}I", data), 768
    parts = [words[i:i + short] for i in range(0, len(words), short)]
    out = f"\nexport {name}(): Vec[u32] {{\n    var all = Vec[u32].with_capacity({len(words)})\n"
    out += "".join(f"    {name}_{n}(edit all)\n" for n in range(len(parts))) + "    all\n}\n"
    for n, part in enumerate(parts):
        out += f"\nconst {name.title()}{n}: [u32; {len(part)}] = [\n"
        for i in range(0, len(part), 12):
            out += "    " + ", ".join(map(str, part[i:i + 12])) + ("\n" if i + 12 >= len(part) else ",\n")
        out += f"]\n{name}_{n}(edit all: Vec[u32]) {{ for w in {name.title()}{n} {{ all.push(w) }} }}\n"
    return out


def for_windows(code, kind):
    """From SPIR-V to HLSL, and from that to DXIL"""
    with tempfile.TemporaryDirectory() as place:
        spv, hlsl, dxil = (os.path.join(place, n) for n in ("a.spv", "a.hlsl", "a.dxil"))
        pathlib.Path(spv).write_bytes(code)
        subprocess.run([os.environ.get("SPIRV_CROSS", "spirv-cross"), "--hlsl", "--shader-model", "60", spv, "--output", hlsl], check=True)
        subprocess.run([os.environ.get("DXC", "dxc"), "-nologo", "-T", kind + "_6_0", "-E", "main", "-O3", hlsl, "-Fo", dxil], check=True)
        return pathlib.Path(dxil).read_bytes()


def write_shaders():
    names = "// Made by tools/make.py\n" + f"#define BLOCKS {blocks}\n"
    names += "".join(f"#define {n} values[{i // 4}][{i % 4}]\n" for n, i in number.items())
    (root / "shaders/params.glsl").write_text(names)
    head = "// Made by tools/make.py from the files in shaders/: {}.\n\n"
    head += "// What SDL calls this kind of code, and what it has to be told to expect it\n"
    head += "export const Format: u32 = {}\nexport const Wanted: str = \"SDL.gpu.device.create.shaders.{}\"\n"
    linux = head.format("SPIR-V, for Vulkan", 2, "spirv")
    windows = head.format("DXIL, for Direct3D 12", 8, "dxil")
    for name, file, kind in (("vertex", "full.vert", "vs"), ("fragment", "look.frag", "ps")):
        done = subprocess.run(["glslc", "-O", str(root / "shaders" / file), "-o", "-"], capture_output=True)
        if done.returncode:
            sys.exit(done.stderr.decode())
        linux += words_of(name, done.stdout)
        windows += words_of(name, for_windows(done.stdout, kind))
    (root / "src/shaders.ae").write_text(linux)
    (root / "src/shaders.windows.ae").write_text(windows)


def write_letters():
    """64 letters from light to dark, as distances to their outline."""
    import numpy as np
    from PIL import Image, ImageDraw, ImageFont
    from scipy.ndimage import distance_transform_edt
    wide, high, fine, reach = 24, 40, 8, 4.0
    file = subprocess.run(["fc-match", "-f", "%{file}", "JetBrains Mono:medium"], capture_output=True, text=True).stdout
    font = ImageFont.truetype(file, int(38 * fine))
    found = []
    for code in range(32, 127):
        big = Image.new("L", (wide * fine, high * fine), 0)
        ImageDraw.Draw(big).text((wide * fine / 2, 30.5 * fine), chr(code), 255, font, anchor="ms")
        inside = np.asarray(big) > 127
        found.append((inside.mean(), code, inside))
    found.sort(key=lambda f: (f[0], f[1]))
    # As evenly as possible from the lightest to the darkest
    goals = np.linspace(found[0][0], found[-1][0], 64)
    chosen, left = [], list(found)
    for i, goal in enumerate(goals):
        room = len(left) - (63 - i)
        k = min(range(room), key=lambda k: abs(left[k][0] - goal))
        chosen.append(left[k])
        left = left[k + 1:]
    cells = []
    for _, _, inside in chosen:
        if inside.any():
            far = distance_transform_edt(inside) - distance_transform_edt(~inside)
        else:
            far = np.full(inside.shape, -1000.0)
        far = far.reshape(high, fine, wide, fine).mean(axis=(1, 3)) / fine
        cells.append(np.clip(127.5 + far / reach * 127.5, 0, 255).astype(np.uint8))
    picture = np.concatenate(cells, axis=1)
    out = "// Made by tools/make.py: 64 letters from light to dark, next to each other.\n"
    out += f"// Each point says how far it is from the outline. The font is {pathlib.Path(file).stem}.\n"
    out += f"\nexport const Across: u32 = {wide * 64}\nexport const Down: u32 = {high}\n"
    out += words_of("points", picture.tobytes())
    (root / "src/letters.ae").write_text(out)
    print("letters:", "".join(chr(c[1]) for c in chosen))


write_params()
write_shaders()
if "--letters" in sys.argv:
    write_letters()
print(f"{len(number)} settings in {blocks} blocks")
