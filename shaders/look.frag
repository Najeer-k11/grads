#version 450
#extension GL_GOOGLE_include_directive : require
#include "params.glsl"
// Draws a look. Every effect that has to see what is around a point is a stage
// of its own, which reads what the one before it has made. gpu.ae leaves out
// the stages that nothing needs.
//
// Everything repeats after one round of `round_`, so each animation is a loop.
layout(location = 0) out vec4 result;

layout(set = 2, binding = 0) uniform sampler2D Before;
layout(set = 2, binding = 1) uniform sampler2D Photo;
layout(set = 2, binding = 2) uniform sampler2D Letters;
layout(set = 3, binding = 0) uniform Look {
    vec4 size;   // width, height, pixels for one unit, the stage
    vec4 more;   // where in the round (0 to 1), a number for the grain, how many colors, the shape of the photo or 0
    vec4 stops[8]; // colors in OKLab, and where they are
    vec4 values[BLOCKS];
};

#define round_ more.x
const float Turn = 6.2831853;

bool on(float v) { return v > 0.5; }
int number(float v) { return int(v + 0.5); }

// ---- Randomness

uvec3 pcg(uvec3 v) {
    v = v * 1664525u + 1013904223u;
    v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
    v ^= v >> 16u;
    v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
    return v;
}
vec3 random3(vec2 cell, float seed) {
    return vec3(pcg(uvec3(ivec3(ivec2(cell), int(seed)) + 32768))) / 4294967295.0;
}
float random1(vec2 cell, float seed) { return random3(cell, seed).x; }

// Smooth noise from about -1 to 1. Its slopes turn with time, so it flows
// without going anywhere, and comes back to where it was.
float noise(vec2 p, float seed) {
    vec2 i = floor(p), f = p - i;
    vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    float corner[4];
    for (int k = 0; k < 4; k++) {
        vec2 o = vec2(k & 1, k >> 1);
        vec3 r = random3(i + o, seed);
        float a = Turn * (r.x + (r.y < 0.5 ? round_ : -round_));
        corner[k] = dot(vec2(cos(a), sin(a)), f - o);
    }
    return 1.5 * mix(mix(corner[0], corner[1], u.x), mix(corner[2], corner[3], u.x), u.y);
}

float layers(vec2 p, float detail, float seed) {
    float sum = 0.0, high = 1.0, all = 0.0;
    for (int i = 0; i < 7; i++) {
        float part = clamp(detail + 1.0 - float(i), 0.0, 1.0);
        if (part <= 0.0) break;
        sum += part * high * noise(p, seed + float(i) * 17.0);
        all += part * high;
        high *= 0.5;
        p = mat2(1.6, 1.2, -1.2, 1.6) * p + 3.7;
    }
    return sum / max(all, 0.001) * (1.0 + 0.25 * min(detail, 2.0));
}

// ---- Colors

vec3 to_srgb(vec3 lab) {
    vec3 l = vec3(lab.x + 0.3963377774 * lab.y + 0.2158037573 * lab.z,
                  lab.x - 0.1055613458 * lab.y - 0.0638541728 * lab.z,
                  lab.x - 0.0894841775 * lab.y - 1.2914855480 * lab.z);
    l = l * l * l;
    vec3 c = clamp(vec3(4.0767416621 * l.x - 3.3077115913 * l.y + 0.2309699292 * l.z,
                       -1.2684380046 * l.x + 2.6097574011 * l.y - 0.3413193965 * l.z,
                       -0.0041960863 * l.x - 0.7034186147 * l.y + 1.7076147010 * l.z), 0.0, 1.0);
    return mix(12.92 * c, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}

vec3 palette(float t) {
    int count = number(more.z);
    t = clamp(t, 0.0, 1.0);
    vec3 c = stops[0].xyz;
    for (int i = 1; i < count; i++) {
        float from = stops[i - 1].w, to = stops[i].w;
        c = mix(c, stops[i].xyz, clamp((t - from) / max(to - from, 0.0001), 0.0, 1.0));
    }
    return c;
}

float light(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
vec3 screen(vec3 a, vec3 b) { return 1.0 - (1.0 - a) * (1.0 - b); }
vec3 hard(vec3 a, vec3 b) { return mix(2.0 * a * b, screen(a, 2.0 * b - 1.0), step(0.5, b)); }
vec3 soft(vec3 a, vec3 b) {
    vec3 d = mix(((16.0 * a - 12.0) * a + 4.0) * a, sqrt(a), step(0.25, a));
    return mix(a - (1.0 - 2.0 * b) * a * (1.0 - a), a + (2.0 * b - 1.0) * (d - a), step(0.5, b));
}

// Normal, Multiply, Screen, Overlay, Soft light, Hard light, Color, Difference, Exclusion, Additive
vec3 blend(int how, vec3 below, vec3 above) {
    switch (how) {
        case 1: return below * above;
        case 2: return screen(below, above);
        case 3: return hard(above, below);
        case 4: return soft(below, above);
        case 5: return hard(below, above);
        case 6: return clamp(above + light(below) - light(above), 0.0, 1.0);
        case 7: return abs(below - above);
        case 8: return below + above - 2.0 * below * above;
        case 9: return min(below + above, 1.0);
        default: return above;
    }
}

// ---- Stage 0: the photo, the gradient, waves, blobs and light

// The picture is one unit large, whatever its shape is.
vec2 shape() { return size.xy / sqrt(size.x * size.y); }

vec3 gradient(vec2 p) {
    int kind = number(Shape);
    float seed = Seed * 101.0;
    vec2 q = p * Scale * 1.4;
    // Flow lets the picture run along the noise like ink in water.
    for (int i = 0; i < 4 && Flow > 0.0; i++) {
        float e = 0.05;
        float a = noise(q * 0.9, seed + 50.0), b = noise(q * 0.9 + vec2(e, 0), seed + 50.0), c = noise(q * 0.9 + vec2(0, e), seed + 50.0);
        vec2 along = vec2(c - a, a - b) / e;
        q += along * Flow * 0.16;
        p += along * Flow * 0.09;
    }
    vec2 bend = vec2(layers(q, Detail, seed), layers(q + 11.3, Detail, seed + 7.0));
    vec2 w = p + bend * Warp * 0.42;
    float t = 0.0;
    if (kind == 0) {
        float a = radians(Angle);
        vec2 way = vec2(sin(a), -cos(a));
        t = dot(w, way) / (abs(shape().x * way.x) + abs(shape().y * way.y)) + 0.5;
    } else if (kind == 1) {
        t = length(w - (vec2(CenterX, CenterY) - 0.5) * shape()) / 0.72;
    } else if (kind == 2) {
        vec2 d = w - (vec2(CenterX, CenterY) - 0.5) * shape();
        t = abs(fract(atan(d.y, d.x) / Turn + 0.25) * 2.0 - 1.0);
    } else if (kind == 3) {
        // Each color has places from which it spreads.
        vec3 sum = vec3(0.0);
        float all = 0.0;
        int count = number(more.z);
        for (int i = 0; i < 8; i++) {
            vec3 r = random3(vec2(i, 3), seed), s = random3(vec2(i, 9), seed);
            vec2 place = (r.xy - 0.5) * shape() * 1.15 + 0.13 * vec2(sin(Turn * (round_ + s.x)), cos(Turn * (round_ * (s.z < 0.5 ? 1.0 : -1.0) + s.y)));
            vec2 d = w - place;
            float weight = pow(1.0 / (dot(d, d) + 0.012), 1.0 + Contrast * 0.9) * (0.5 + r.z);
            sum += stops[i % count].xyz * weight;
            all += weight;
        }
        return sum / all;
    } else if (kind == 4) {
        vec2 deep = vec2(layers(q + bend * (0.4 + Warp * 1.6), Detail, seed + 21.0), layers(q + bend.yx * (0.4 + Warp * 1.6) + 4.1, Detail, seed + 33.0));
        t = 0.5 + 0.62 * layers(q * 0.7 + deep * (0.3 + Warp * 0.9), Detail, seed + 43.0);
    } else {
        vec2 c = (vec2(CenterX, CenterY) - 0.5) * shape();
        vec2 off = 0.3 * vec2(cos(Turn * round_ + 0.6), sin(Turn * round_ + 0.6));
        float a = length(w - c - off) / 0.5, b = length(w - c + off) / 0.38;
        float h = clamp(0.5 + (b - a) / 0.7, 0.0, 1.0);
        t = mix(b, a, h) - 0.35 * h * (1.0 - h);
    }
    return palette((t - 0.5) * Contrast + 0.5);
}

float ring(float r) {
    float s = sin(Turn * (r * mix(2.0, 22.0, WavesOften) - WavesPhase - round_ * 2.0));
    return sign(s) * pow(abs(s), mix(1.8, 0.2, WavesSharp));
}

float reach(vec2 d, int kind, float r) {
    if (kind == 1) { vec2 s = d * d; return pow(dot(s, s), 0.25); }
    if (kind == 2) return (abs(d.x) + abs(d.y)) * 0.85;
    if (kind == 3) {
        float a = atan(d.y, d.x);
        return length(d) * (1.0 + 0.2 * sin(3.0 * a + r * 40.0 + Turn * round_) + 0.12 * sin(5.0 * a - r * 70.0 - Turn * round_));
    }
    return length(d);
}

float blob(vec2 d, float r, float chance) {
    float x = reach(d, number(BlobsShape), chance) / max(r, 0.001);
    float edge = mix(0.04, 1.0, BlobsSoft);
    return 1.0 - smoothstep(1.0 - edge * 0.9, 1.0 + edge * 0.6, x);
}

vec3 blobs(vec2 p, vec3 c) {
    float sum = 0.0, most = 0.0;
    float seed = BlobsSeed * 7.0 + 900.0;
    if (number(BlobsLayout) == 0) {
        for (int i = 0; i < number(BlobsCount); i++) {
            vec3 r = random3(vec2(i, 1), seed), s = random3(vec2(i, 2), seed);
            vec2 place = (r.xy - 0.5) * shape() * BlobsSpread * 2.0;
            place += BlobsDrift * 0.35 * vec2(sin(Turn * (round_ + s.x)), sin(Turn * (round_ * (1.0 + step(0.5, s.z)) + s.y)));
            float f = blob(p - place, BlobsSize * mix(0.7, 1.15, r.z), s.x);
            sum += f;
            most = max(most, f);
        }
    } else {
        float cell = mix(0.42, 0.07, BlobsDensity);
        vec2 at_cell = floor(p / cell);
        for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
            vec2 k = at_cell + vec2(x, y);
            vec3 r = random3(k, seed), s = random3(k, seed + 1.0);
            vec2 place = (k + 0.5 + (r.xy - 0.5) * 0.8) * cell;
            place += BlobsDrift * 0.35 * cell * vec2(sin(Turn * (round_ + s.x)), cos(Turn * (round_ + s.y)));
            float f = blob(p - place, BlobsSize * cell * mix(0.5, 1.5, r.z), s.z);
            sum += f;
            most = max(most, f);
        }
    }
    float f = mix(most, sum, BlobsMerge);
    float solid = smoothstep(0.0, mix(0.5, 0.9, BlobsSoft), f);
    return mix(c, to_srgb(palette(1.0 - clamp(f / mix(1.0, 1.35, BlobsMerge), 0.0, 1.0))), solid * BlobsBlend);
}

// The nearest and the second nearest of points that swim around
vec2 nearest(vec2 p, float seed) {
    vec2 i = floor(p), best = vec2(9.0);
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
        vec2 k = i + vec2(x, y);
        vec3 r = random3(k, seed);
        vec2 d = k + 0.5 + 0.38 * vec2(sin(Turn * (r.x + round_ * (r.z < 0.5 ? 1.0 : 2.0))), cos(Turn * (r.y + round_))) - p;
        float l = length(d);
        if (l < best.x) best = vec2(l, best.x); else if (l < best.y) best.y = l;
    }
    return best;
}

vec3 lights(vec2 p, vec3 c) {
    int mode = number(LightMode);
    vec2 d = p - (vec2(LightX, LightY) - 0.5) * shape();
    float r = length(d);
    if (mode == 1) {
        float w = exp(-r * r / pow(mix(0.08, 0.75, LightRadius), 2.0));
        float breath = 1.0 + 0.12 * sin(Turn * round_);
        c = screen(c, clamp(vec3(1.0, 0.94, 0.84) * w * LightAmount * 1.25 * breath, 0.0, 1.0));
    } else if (mode == 2) {
        vec2 way = d / max(r, 0.0001);
        float many = mix(1.5, 11.0, LightDensity);
        float s = 0.5 + 0.5 * noise(way * many, 301.0) + 0.3 * noise(way * many * 2.7 + 5.0, 302.0);
        float w = pow(clamp(s, 0.0, 1.0), 3.0) * exp(-r * 1.15) * 1.7 + 0.5 * exp(-r * r * 26.0);
        c = screen(c, clamp(vec3(1.0, 0.96, 0.88) * w * LightAmount, 0.0, 1.0));
    } else if (mode == 3) {
        float where = light(c) * 1.3 + 0.7 * noise(p * 1.7, 311.0) + dot(p, vec2(0.6, -0.8)) + round_;
        float bands = floor(mix(1.0, 7.0, LightBands) + 0.5);
        vec3 film = 0.5 + 0.5 * cos(Turn * (bands * where + vec3(0.0, 0.33, 0.67)));
        c = mix(c, screen(soft(c, film), film * 0.28), LightAmount);
    } else if (mode == 4) {
        vec2 q = p * mix(9.0, 2.5, LightScale);
        q += 0.35 * vec2(noise(q * 0.8, 321.0), noise(q * 0.8 + 7.0, 322.0));
        vec2 a = nearest(q, 331.0), b = nearest(q * 1.37 + 3.1, 332.0);
        float w = pow(1.0 - clamp(a.y - a.x, 0.0, 1.0), 7.0) + 0.6 * pow(1.0 - clamp(b.y - b.x, 0.0, 1.0), 9.0);
        c = screen(c, clamp(vec3(0.86, 1.0, 0.98) * w * LightAmount, 0.0, 1.0));
    }
    return c;
}

vec3 scene(vec2 uv) {
    vec2 p = (uv - 0.5) * shape();
    float r = 0.0, fade = 0.0;
    if (on(WavesOn) || WavesPush > 0.0) {
        vec2 d = p - (vec2(WavesX, WavesY) - 0.5) * shape();
        r = length(d);
        fade = exp(-WavesFade * 5.0 * r);
        p += d / max(r, 0.0001) * ring(r) * WavesPush * 0.09 * fade;
    }
    vec3 lab = gradient(p);
    if (on(WavesOn)) lab = mix(lab, palette(mix(0.5 + 0.5 * ring(r), clamp(r / 0.75, 0.0, 1.0), 0.3)), mix(1.0, fade, 0.85));
    vec3 c = to_srgb(lab);
    if (more.w > 0.0) {
        // As large as needed to fill the picture
        vec2 q = p / shape();
        float wide = size.x / size.y / more.w;
        q *= wide > 1.0 ? vec2(1.0, 1.0 / wide) : vec2(wide, 1.0);
        vec2 free = 1.0 - (wide > 1.0 ? vec2(1.0, 1.0 / wide) : vec2(wide, 1.0)) / ImageZoom;
        vec3 photo = texture(Photo, q / ImageZoom + 0.5 + (vec2(ImageX, ImageY) - 0.5) * free).rgb;
        c = mix(photo, blend(number(ImageBlend), photo, c), ImageOver);
    }
    if (on(BlobsOn)) c = blobs(p, c);
    if (number(LightMode) > 0) c = lights(p, c);
    return clamp(c, 0.0, 1.0);
}

// ---- Stage 1: glass, and what a lens does

vec3 before(vec2 uv) { return textureLod(Before, clamp(uv, 0.5 / size.xy, 1.0 - 0.5 / size.xy), 0.0).rgb; }

vec3 optics(vec2 uv) {
    int mode = number(GlassMode);
    vec2 shift = vec2(0.0);
    float dark = 0.0, bright = 0.0, blur = 0.0;
    if (mode == 1) {
        float x = uv.x * GlassStrips, f = fract(x) * 2.0 - 1.0;
        // A round rod shows much of what is behind it, and most of that at its edges.
        shift.x = GlassAmount * 0.82 * (f * abs(f) * 0.75 + f * 0.25);
        shift.y = GlassAmount * 0.03 * f;
        dark = smoothstep(0.2, 1.0, f) * 0.6 + smoothstep(0.9, 1.0, -f) * 0.3;
        bright = exp(-pow((f + 0.86) / 0.09, 2.0)) + 0.35 * exp(-pow((f + 0.45) / 0.3, 2.0));
    } else if (mode == 2) {
        float cell = size.x / GlassCells;
        vec2 f = fract(uv * size.xy / cell) * 2.0 - 1.0;
        shift = GlassAmount * 0.3 * f * (0.4 + 0.6 * dot(f, f) * 0.5);
        shift.y *= size.x / size.y;
        float edge = max(abs(f.x), abs(f.y));
        dark = smoothstep(0.55, 1.0, edge) * (0.45 + 0.55 * smoothstep(-0.6, 0.8, f.x + f.y));
        bright = smoothstep(0.8, 0.95, max(-f.x, -f.y)) * (1.0 - smoothstep(0.95, 1.0, edge)) + 0.3 * exp(-dot(f + 0.4, f + 0.4) * 5.0);
    } else if (mode == 3) {
        vec2 d = (uv - vec2(GlassX, GlassY)) * shape();
        float r = length(d);
        float fade = exp(-GlassFade * 3.0 * r);
        float a = Turn * (r * GlassRings - GlassPhase - round_ * 2.0);
        shift = d / max(r, 0.0001) * sin(a) * GlassAmount * 0.14 * fade / shape();
        float slope = cos(a) * fade * dot(d / max(r, 0.0001), normalize(vec2(-0.6, -0.8)));
        dark = max(-slope, 0.0) + 0.3 * fade * max(-sin(a), 0.0);
        bright = pow(max(slope, 0.0), 3.0) * 1.6;
    } else if (mode == 4) {
        vec2 q = (uv - 0.5) * shape() * 1000.0 / GlassScale * 0.35;
        shift = vec2(noise(q, 401.0) + 0.5 * noise(q * 2.3, 402.0), noise(q + 9.0, 403.0) + 0.5 * noise(q * 2.3, 404.0)) * GlassAmount * GlassBumps * 0.085;
        blur = GlassAmount * 0.05;
    }
    vec2 center = uv + shift;
    blur = max(blur, Softness * Softness * 0.2);
    // The further from the middle, the more the colors part.
    vec2 part = (uv - 0.5) * Aberration * 0.055 + shift * Aberration * 0.35;
    vec3 c = vec3(0.0);
    if (blur < 0.0004) {
        c = vec3(before(center + part).r, before(center).g, before(center - part).b);
    } else {
        const int Taps = 96;
        float all = 0.0, turned = random1(gl_FragCoord.xy, 77.0) * 0.6;
        for (int i = 0; i < Taps; i++) {
            float r = sqrt((float(i) + 0.5) / float(Taps)), a = float(i) * 2.3999632 + turned;
            vec2 o = center + vec2(cos(a), sin(a)) * r * blur / shape();
            float w = exp(-2.2 * r * r);
            c += w * (Aberration > 0.0 ? vec3(before(o + part).r, before(o).g, before(o - part).b) : before(o));
            all += w;
        }
        c /= all;
    }
    if (mode > 0 && mode < 4) {
        c *= 1.0 - clamp(dark, 0.0, 1.0) * GlassShadow;
        c = screen(c, vec3(clamp(bright * GlassShine * 1.6, 0.0, 1.0)));
    }
    return c;
}

// ---- Stage 2: large pixels, and fewer colors

float bayer(ivec2 p) {
    int sum = 0;
    for (int i = 0; i < 3; i++) {
        int x = (p.x >> i) & 1, y = (p.y >> i) & 1;
        sum |= (((x ^ y) << 1) | y) << (2 * (2 - i));
    }
    return (float(sum) + 0.5) / 64.0;
}

vec3 pixels(vec2 uv) {
    vec2 dot_ = uv * size.xy;
    vec2 cell = dot_;
    if (on(DitherOn)) {
        float s = max(DitherScale * size.z, 1.0);
        cell = floor(dot_ / s);
        dot_ = (cell + 0.5) * s;
    }
    vec3 c;
    if (on(PixelOn)) {
        float s = max(PixelSize * size.z, 1.0);
        // The middle of the picture is the middle of a pixel or an edge.
        vec2 from = floor((dot_ - size.xy * 0.5) / s) * s + size.xy * 0.5;
        c = vec3(0.0);
        for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) c += before((from + (vec2(x, y) + 0.5) * s / 4.0) / size.xy);
        c /= 16.0;
    } else c = before(dot_ / size.xy);
    if (on(DitherOn)) {
        float t;
        int kind = number(DitherKind);
        if (kind == 0) t = bayer(ivec2(cell) & 7);
        else {
            t = random1(cell, 501.0 + more.y);
            if (kind == 2) {
                // Without what the neighbors have in common, only fine noise is left.
                float sum = 0.0;
                for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) sum += random1(cell + vec2(x, y), 501.0 + more.y);
                t = clamp(0.5 + (t - sum / 9.0) * 0.95, 0.0, 1.0);
            }
        }
        float levels = floor(DitherLevels + 0.5) - 1.0;
        c = mix(c, clamp(floor(c * levels + t) / levels, 0.0, 1.0), DitherAmount);
    }
    return c;
}

// ---- Stage 3: halftone

float triangle(vec2 p, float r) {
    p.y += r * 0.25;
    p.x = abs(p.x);
    return max(p.x * 0.866 + p.y * 0.5, -p.y) - r * 0.5;
}

vec3 color_of(float hex) {
    int h = int(hex + 0.5);
    return vec3((h >> 16) & 255, (h >> 8) & 255, h & 255) / 255.0;
}

vec3 halftone(vec2 uv) {
    float s = max(HalftoneCell * size.z, 2.0);
    vec2 p = (uv - 0.5) * size.xy / s;
    if (on(HalftoneStagger)) p.x += 0.5 * mod(floor(p.y), 2.0);
    vec2 cell = floor(p), f = p - cell - 0.5;
    vec2 middle = cell + 0.5;
    if (on(HalftoneStagger)) middle.x -= 0.5 * mod(cell.y, 2.0);
    vec3 c = before(middle * s / size.xy + 0.5);
    int style = number(HalftoneStyle);
    float r = 0.5 * HalftoneDot * (style == 3 ? 0.8 : sqrt(clamp(light(c), 0.0, 1.0)) * 0.98 + 0.02);
    float d;
    if (style == 1) { float w = r * 0.32; d = abs(length(f) - r + w * 0.5) - w * 0.5; }
    else if (style == 2 && mod(cell.x + cell.y, 2.0) > 0.5) d = max(abs(f.x), abs(f.y)) - r * 0.88;
    else if (style == 4) d = triangle(vec2(f.x, -f.y), r * 1.7);
    else if (style == 5) d = (abs(f.x) + abs(f.y) - r * 1.25) * 0.707;
    else d = length(f) - r;
    float solid = clamp(0.5 - d * s, 0.0, 1.0);
    vec3 paper = mix(before(uv) * 0.18, color_of(HalftoneInk), HalftonePaper);
    if (HalftoneEmboss > 0.0) {
        float up = dot(f / max(r, 0.01), normalize(vec2(-0.7, -0.7)));
        c = clamp(c * (1.0 + up * 0.55 * HalftoneEmboss) + pow(max(up, 0.0), 6.0) * 0.45 * HalftoneEmboss, 0.0, 1.0);
        float below = clamp(0.5 - (length(f - 0.09) - r) * s * 0.12, 0.0, 1.0);
        paper *= 1.0 - below * 0.45 * HalftoneEmboss;
    }
    return mix(paper, c, solid);
}

// ---- Stage 4: plaid

vec3 plaid(vec2 uv) {
    float a = radians(PlaidAngle);
    mat2 turn = mat2(cos(a), sin(a), -sin(a), cos(a));
    vec2 p = turn * ((uv - 0.5) * size.xy);
    vec2 s = max(vec2(PlaidColumn, PlaidRow) * size.z, 2.0);
    vec2 cell = floor(p / s), f = p / s - cell;
    vec3 here = before(uv);
    vec3 c = mix(here, vec3(1.0), PlaidPaper);
    int how = number(PlaidBlend);
    for (int i = 0; i < 2; i++) {
        vec2 middle = p;
        middle[i] = (cell[i] + 0.5) * s[i];
        vec3 tint = before((middle * turn) / size.xy + 0.5);
        // Broad and narrow bands take turns, and none is like its neighbor.
        float own = 0.35 + 0.65 * random1(vec2(cell[i], i), 601.0);
        float edge = 0.5 * PlaidBand;
        float band = clamp((edge - abs(f[i] - 0.5)) * s[i] + 0.5, 0.0, 1.0);
        float threads = 0.94 + 0.06 * sin(p[i] / size.z * 2.1);
        float much = (i == 0 ? PlaidAcross : PlaidDown) * own * band * threads;
        c = mix(c, blend(how, c, tint), much);
    }
    float weave = mod(floor(p.x / size.z / 1.5) + floor(p.y / size.z / 1.5), 2.0);
    return clamp(c * (0.98 + 0.02 * weave), 0.0, 1.0);
}

// ---- Stage 5: ASCII

vec3 ascii(vec2 uv) {
    vec2 s = max(vec2(AsciiSize, AsciiSize * AsciiHigh) * size.z, 2.0);
    vec2 p = uv * size.xy / s, cell = floor(p), f = p - cell;
    vec3 c = before((cell + 0.5) * s / size.xy);
    float v = clamp(light(c) * AsciiLight, 0.0, 1.0);
    v = clamp(v + (random1(cell, 701.0) - 0.5) * AsciiScatter, 0.0, 1.0);
    float steps = max(floor(AsciiDensity + 0.5) - 1.0, 1.0);
    v = floor(v * steps + 0.5) / steps;
    vec2 q = (f - 0.5) * s; // in pixels
    float small = min(s.x, s.y), d;
    int style = number(AsciiStyle);
    float much;
    if (style == 0) {
        float n = floor(v * 63.0 + 0.5);
        // Letters keep their shape in cells that are higher.
        vec2 g = vec2(q.x / s.x, q.y / (s.x * 40.0 / 24.0)) + 0.5;
        float far = 0.0;
        if (g.y > 0.0 && g.y < 1.0) far = textureLod(Letters, vec2((n + clamp(g.x, 0.03, 0.97)) / 64.0, g.y), 0.0).r;
        much = clamp((far - 0.5) * 8.0 * s.x / 24.0 + 0.5 + (AsciiFill - 1.0) * 0.8, 0.0, 1.0) * min(AsciiFill * 2.0, 1.0) * step(0.02, far);
    } else {
        float w = v * AsciiFill;
        if (style == 1) d = max(abs(q.x) - s.x * 0.5 * sqrt(w), abs(q.y) - s.y * 0.5 * sqrt(w));
        else if (style == 2) d = length(q) - small * 0.5 * sqrt(w);
        else if (style == 3) d = abs(q.y) - s.y * 0.45 * w;
        else if (style == 4) d = max(min(abs(q.x), abs(q.y)) - small * 0.3 * w, max(abs(q.x), abs(q.y)) - small * 0.46);
        else d = abs(q.x * s.y + q.y * s.x) / length(s) - small * 0.42 * w;
        much = clamp(0.5 - d, 0.0, 1.0) * step(0.004, w);
    }
    vec3 ink = clamp(c * AsciiLight * 1.1 + 0.04, 0.0, 1.0);
    vec3 here = before(uv);
    vec3 below = here * AsciiBehind;
    int how = number(AsciiBlend);
    vec3 made = how == 0 ? mix(below, ink, much) : how == 1 ? screen(below, ink * much) : min(below + ink * much, 1.0);
    return mix(here, made, AsciiAmount);
}

// ---- Stage 6: the pattern and the grain

float box(vec2 p, vec2 half_, float r) {
    vec2 q = abs(p) - half_ + r;
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

vec2 turned(vec2 p, float a) { return vec2(cos(a) * p.x - sin(a) * p.y, sin(a) * p.x + cos(a) * p.y); }

// How much of the picture can be seen between the gaps
float tiles(vec2 p) {
    vec2 many = floor(vec2(PatternColumns, PatternRows) + 0.5);
    float gap = PatternGap * size.z;
    vec2 one = (size.xy - gap) / many;
    p -= gap * 0.5;
    vec2 cell = clamp(floor(p / one), vec2(0.0), many - 1.0);
    vec2 from = cell, to = cell;
    int kind = number(PatternLayout);
    if (kind == 0) {
        // Four cells at a time are put together in one of six ways.
        vec2 start = floor(cell * 0.5) * 2.0, k = cell - start;
        int way = int(random1(start, 801.0) * 6.0);
        if (way == 0) { from = start; to = start + 1.0; }
        else if (way == 1 && k.y < 0.5 || way == 2 && k.y > 0.5 || way == 5) { from.x = start.x; to.x = start.x + 1.0; }
        else if (way == 3 && k.x < 0.5 || way == 4 && k.x > 0.5) { from.y = start.y; to.y = start.y + 1.0; }
    } else if (kind == 2) {
        // Rows of tiles with different lengths
        float shift = mod(cell.y, 3.0), x = cell.x + shift;
        float start = floor(x / 3.0) * 3.0, k = x - start;
        float way = random1(vec2(start, cell.y), 811.0);
        if (way < 0.4 && k < 1.5) { from.x = start - shift; to.x = start + 1.0 - shift; }
        else if (way > 0.4 && way < 0.8 && k > 0.5) { from.x = start + 1.0 - shift; to.x = start + 2.0 - shift; }
    }
    from = max(from, 0.0);
    to = min(to, many - 1.0);
    vec2 half_ = (to - from + 1.0) * one * 0.5 - gap * 0.5;
    vec2 q = p - (from + to + 1.0) * 0.5 * one;
    float least = min(half_.x, half_.y);
    if (kind == 3) return clamp(0.5 - (length(q) - least), 0.0, 1.0);
    return clamp(0.5 - box(q, half_, min(PatternCorner / 50.0 * min(one.x, one.y) * 0.5, least)), 0.0, 1.0);
}

vec4 over(vec4 a, vec3 c, float much) { return vec4(mix(a.rgb, c, much), max(a.a, much)); }

// Small shapes: their color, and how much of it there is
vec4 motifs(vec2 p) {
    float gap = PatternSpacing * size.z, s = PatternScale * size.z;
    float wide = PatternWidth * size.z;
    bool open = on(PatternStroke);
    vec3 ink = color_of(PatternInk);
    p = turned(p - size.xy * 0.5, radians(PatternTurn));
    vec2 cell = floor(p / gap), f = p - (cell + 0.5) * gap;
    int family = number(PatternFamily);
    int kind = family == 0 ? number(PatternGeometric) : family == 1 ? number(PatternOrganic) : number(PatternMemphis);
    float d = 1e6;
    if (family == 0) {
        if (kind == 0) d = length(f) - s;
        else if (kind == 1) { vec2 e = gap * 0.5 - abs(f); d = min(e.x, e.y) - s * 0.25; }
        else if (kind == 2) { vec2 e = gap * 0.5 - abs(f); d = min(e.x, e.y) * (mod(cell.x + cell.y, 2.0) < 0.5 ? -1.0 : 1.0); }
        else if (kind == 3) d = triangle(vec2(f.x, -f.y), s * 1.8);
        else if (kind == 4) d = abs(fract((p.x + p.y) * 0.7071 / gap) - 0.5) * gap - s * 0.5;
        else d = abs(fract(length(p) / gap) - 0.5) * gap - s * 0.35;
        if (open) d = abs(d) - wide * 0.5;
        return vec4(ink, clamp(0.5 - d, 0.0, 1.0));
    }
    if (family == 1 && kind == 1) {
        float y = p.y + sin(p.x / gap * Turn * 0.5) * gap * 0.28;
        d = abs(fract(y / gap) - 0.5) * gap - s * 0.35;
        if (open) d = abs(d) - wide * 0.5;
        return vec4(ink, clamp(0.5 - d, 0.0, 1.0));
    }
    int count = number(more.z);
    if (family == 2 && kind == 2) {
        // Chips of stone: cells of points, with gaps between them
        vec2 q = p / gap, i = floor(q), best = vec2(9.0), who = vec2(0.0);
        for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
            vec2 k = i + vec2(x, y);
            float l = length(k + random3(k, 821.0).xy - q);
            if (l < best.x) { best = vec2(l, best.x); who = k; } else if (l < best.y) best.y = l;
        }
        vec3 r = random3(who, 822.0);
        d = (0.12 + 0.3 * r.y - (best.y - best.x) * 0.5) * gap - s * 0.4;
        if (open) d = abs(d) - wide * 0.5;
        vec3 c = r.z < 0.3 ? ink : to_srgb(stops[int(r.x * float(count)) % count].xyz);
        return vec4(c, clamp(0.5 - d, 0.0, 1.0));
    }
    vec4 made = vec4(ink, 0.0);
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
        vec2 k = cell + vec2(x, y);
        vec3 r = random3(k, 831.0), t = random3(k, 832.0);
        vec2 q = turned(p - (k + 0.5 + (r.xy - 0.5) * 0.7) * gap, r.z * Turn);
        float z = s * (0.6 + 0.8 * t.x);
        vec3 c = ink;
        int which = int(t.y * 3.0);
        if (family == 1) {
            if (kind == 0) d = which == 0 ? length(q) - z : which == 1 ? box(q, vec2(z * 0.85), 0.0) : triangle(q, z * 1.8);
            else if (kind == 2) { float a = atan(q.y, q.x); d = length(q) - z * 1.25 * (1.0 + 0.22 * sin(3.0 * a + t.z * 9.0) + 0.12 * sin(5.0 * a)); }
            else d = box(vec2(q.x, q.y - sin(q.x / z * 2.6) * z * 0.45), vec2(z * 1.9, z * 0.16), z * 0.16) * 0.7;
        } else {
            c = t.z < 0.34 ? ink : to_srgb(stops[int(r.z * 97.0) % count].xyz);
            if (kind == 1) d = box(q, vec2(z, z * 0.38), z * 0.1);
            else {
                which = int(t.y * 6.0);
                if (which == 0) d = length(q) - z;
                else if (which == 1) d = triangle(q, z * 1.9);
                else if (which == 2) d = min(box(q, vec2(z, z * 0.2), 0.0), box(q, vec2(z * 0.2, z), 0.0));
                else if (which == 3) d = box(vec2(q.x, q.y - sin(q.x / z * 3.0) * z * 0.4), vec2(z * 1.7, z * 0.17), z * 0.17) * 0.7;
                else if (which == 4) d = max(length(q) - z, q.y);
                else d = abs(length(q) - z) - z * 0.18;
            }
        }
        if (open) d = abs(d) - wide * 0.5;
        made = over(made, c, clamp(0.5 - d, 0.0, 1.0));
    }
    return made;
}

vec3 finish(vec2 uv) {
    vec3 c = texelFetch(Before, ivec2(gl_FragCoord.xy), 0).rgb;
    vec2 p = gl_FragCoord.xy;
    if (on(PatternOn)) {
        if (number(PatternStyle) == 0) c = mix(color_of(PatternInk), c, tiles(p));
        else { vec4 m = motifs(p); c = mix(c, m.rgb, m.a); }
    }
    if (on(GrainOn) && GrainAmount > 0.0) {
        float s = max(GrainSize * size.z, 0.5);
        vec2 q = p / max(s, 1.0);
        float g;
        if (s <= 1.0) g = random1(p, 900.0 + more.y);
        else {
            vec2 i = floor(q), f = smoothstep(0.0, 1.0, q - i);
            g = mix(mix(random1(i, 900.0 + more.y), random1(i + vec2(1, 0), 900.0 + more.y), f.x),
                    mix(random1(i + vec2(0, 1), 900.0 + more.y), random1(i + vec2(1, 1), 900.0 + more.y), f.x), f.y);
        }
        // Finer than a pixel is weaker, as if it were blurred.
        float much = GrainAmount * min(s + 0.15, 1.0);
        const int kinds[7] = int[7](9, 3, 4, 1, 2, 7, 8);
        int how = kinds[clamp(number(GrainBlend), 0, 6)];
        if (how == 9) c += (g - 0.5) * 1.25 * much;
        else c = mix(c, blend(how, c, vec3(g)), min(much * 2.4, 1.0));
    }
    // Hides the steps between the 256 shades of a file.
    vec3 fine = random3(p, 990.0 + more.y);
    return clamp(c + (fine - 0.5) / 255.0, 0.0, 1.0);
}

void main() {
    // gl_FragCoord counts from the top.
    vec2 uv = gl_FragCoord.xy / size.xy;
    int stage = number(size.w);
    vec3 c;
    if (stage == 0) c = scene(uv);
    else if (stage == 1) c = optics(uv);
    else if (stage == 2) c = pixels(uv);
    else if (stage == 3) c = halftone(uv);
    else if (stage == 4) c = plaid(uv);
    else if (stage == 5) c = ascii(uv);
    else c = finish(uv);
    result = vec4(c, 1.0);
}
