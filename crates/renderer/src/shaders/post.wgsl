// Everything between the HDR scene and the canvas: ambient occlusion, bloom,
// tone mapping, a light grade and edge smoothing for single-sampled displays.
struct Lens {
    // Rays through the picture, one unit deep: corner + across * u + down * v.
    corner: vec4f, // w = last pass: 1 grade, 2 edges, 0 enlarge
    across: vec4f, // w = half-res pixels per world unit at depth 1
    down: vec4f,
    depth: vec4f,  // 1 / distance along the view axis = x + stored depth * y
    size: vec4f,    // full width, height and their reciprocals
    grade: vec4f,   // exposure, night, unused, bloom strength
    sun: vec4f,     // key colour, golden-hour warmth
};
@group(0) @binding(0) var<uniform> lens: Lens;
@group(0) @binding(1) var smooth_sampler: sampler;
@group(0) @binding(2) var source: texture_2d<f32>;
@group(0) @binding(3) var depths: texture_2d<f32>;
@group(0) @binding(4) var shade: texture_2d<f32>;
@group(0) @binding(5) var glow: texture_2d<f32>;

struct Screen {
    @builtin(position) at: vec4f,
    @location(0) uv: vec2f,
};
@vertex fn vs_screen(@builtin(vertex_index) i: u32) -> Screen {
    let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
    return Screen(vec4f(p * 2. - 1., 0., 1.), vec2f(p.x, 1. - p.y));
}

fn luma(c: vec3f) -> f32 { return dot(c, vec3f(.2126, .7152, .0722)); }
// Interleaved gradient noise. Fixed per pixel, so a still island stays still.
fn grain(p: vec2f) -> f32 { return fract(52.9829189 * fract(dot(floor(p), vec2f(.06711056, .00583715)))); }

// ---------------------------------------------------------------------------
// Ambient occlusion. Half resolution, horizon based, blurred along surfaces.
// ---------------------------------------------------------------------------
fn sight(uv: vec2f) -> vec3f {
    return lens.corner.xyz + lens.across.xyz * uv.x + lens.down.xyz * uv.y;
}
fn depth_at(p: vec2i) -> f32 {
    return textureLoad(depths, clamp(p, vec2i(0), vec2i(textureDimensions(depths)) - 1), 0).r;
}
fn place(p: vec2i) -> vec3f {
    let size = vec2i(textureDimensions(depths));
    let q = clamp(p, vec2i(0), size - 1);
    return sight((vec2f(p) + .5) / vec2f(size)) * textureLoad(depths, q, 0).r;
}
fn nearer(a: vec3f, b: vec3f) -> vec3f { return select(b, a, dot(a, a) < dot(b, b)); }

const REACH: f32 = 1.35;
@fragment fn fs_occlusion(i: Screen) -> @location(0) vec4f {
    let px = vec2i(i.at.xy);
    let z = depth_at(px);
    if z > 150. { return vec4f(1.); }
    let c = place(px);
    let dx = nearer(place(px + vec2i(1, 0)) - c, c - place(px - vec2i(1, 0)));
    let dy = nearer(place(px + vec2i(0, 1)) - c, c - place(px - vec2i(0, 1)));
    let n = normalize(cross(dy, dx));
    let v = -normalize(c);
    // Keep the footprint inside a sensible number of pixels at street level.
    let radius = clamp(lens.across.w * REACH / z, 3., 84.);
    let reach = radius * z / lens.across.w;
    let turn = grain(i.at.xy);
    let step_offset = fract(turn * 7.31 + grain(i.at.yx + 17.));
    var open = 0.;
    for (var s = 0; s < 3; s++) {
        let phi = (f32(s) + turn) * 1.0471976;
        let dir = vec2f(cos(phi), sin(phi));
        // Largest elevation above the surface on each side of the slice.
        var high = vec2f(0.);
        for (var k = 0; k < 4; k++) {
            let t = (f32(k) + .35 + step_offset * .65) / 4.;
            let o = dir * radius * t * t;
            for (var side = 0; side < 2; side++) {
                let q = place(px + vec2i(round(select(-o, o, side == 0)))) - c;
                let len = length(q) + 1e-4;
                let fall = saturate(1. - (len * len) / (reach * reach * 1.4));
                let up = max(0., dot(q / len, n) - .06) * fall;
                high[side] = max(high[side], up);
            }
        }
        open += 1. - .5 * (high.x * high.x + high.y * high.y) - .18 * (high.x + high.y);
    }
    let ao = saturate(open / 3.);
    let far = smoothstep(90., 150., z);
    return vec4f(mix(ao, 1., far));
}

fn blur(at: vec2f, axis: vec2i) -> f32 {
    let p = vec2i(at);
    let z = depth_at(p);
    var sum = textureLoad(shade, p, 0).r;
    var weight = 1.;
    let limit = vec2i(textureDimensions(shade)) - 1;
    for (var k = -4; k <= 4; k++) {
        if k == 0 { continue; }
        let q = clamp(p + axis * k, vec2i(0), limit);
        // Follow sloped ground: tolerate a depth step that grows with distance.
        let same = saturate(1. - abs(depth_at(q) - z) / (.018 * z + .02) / (1. + .35 * abs(f32(k))));
        let w = same * exp(-f32(k * k) * .11);
        sum += textureLoad(shade, q, 0).r * w;
        weight += w;
    }
    return sum / weight;
}
@fragment fn fs_blur_x(i: Screen) -> @location(0) vec4f { return vec4f(blur(i.at.xy, vec2i(1, 0))); }
@fragment fn fs_blur_y(i: Screen) -> @location(0) vec4f { return vec4f(blur(i.at.xy, vec2i(0, 1))); }

// ---------------------------------------------------------------------------
// Bloom. A chain of soft downsamples, added back as a whisper of lens glow.
// ---------------------------------------------------------------------------
fn tap(uv: vec2f) -> vec3f { return textureSampleLevel(source, smooth_sampler, uv, 0.).rgb; }
fn soften(c: vec3f) -> vec3f { return c / (1. + luma(c)); }

fn down(uv: vec2f) -> vec3f {
    let t = 1. / vec2f(textureDimensions(source));
    var box = array<vec3f, 5>(
        (tap(uv + t * vec2f(-1., -1.)) + tap(uv + t * vec2f(1., -1.)) + tap(uv + t * vec2f(-1., 1.)) + tap(uv + t * vec2f(1., 1.))) * .25,
        (tap(uv + t * vec2f(-2., -2.)) + tap(uv + t * vec2f(0., -2.)) + tap(uv + t * vec2f(-2., 0.)) + tap(uv)) * .25,
        (tap(uv + t * vec2f(2., -2.)) + tap(uv + t * vec2f(0., -2.)) + tap(uv + t * vec2f(2., 0.)) + tap(uv)) * .25,
        (tap(uv + t * vec2f(-2., 2.)) + tap(uv + t * vec2f(0., 2.)) + tap(uv + t * vec2f(-2., 0.)) + tap(uv)) * .25,
        (tap(uv + t * vec2f(2., 2.)) + tap(uv + t * vec2f(0., 2.)) + tap(uv + t * vec2f(2., 0.)) + tap(uv)) * .25);
    var share = array<f32, 5>(.5, .125, .125, .125, .125);
    var sum = vec3f(0.);
    for (var k = 0; k < 5; k++) { sum += box[k] * share[k]; }
    return sum;
}
@fragment fn fs_bright(i: Screen) -> @location(0) vec4f {
    // Four soft taps cover sixteen pixels, one pixel of the first level. Weigh
    // them so that single sparkling pixels don't flicker through the chain.
    let t = 1. / vec2f(textureDimensions(source));
    var sum = vec3f(0.);
    var weight = 0.;
    for (var k = 0; k < 4; k++) {
        let o = vec2f(f32(k & 1), f32(k >> 1u)) * 2. - 1.;
        let c = tap(i.uv + t * o);
        let w = 1. / (1. + luma(c));
        sum += c * w;
        weight += w;
    }
    let c = min(sum / weight * lens.grade.x, vec3f(24.));
    // Lamps and glitter glow. Sunlit plaster keeps its edge.
    let knee = mix(1.25, .42, lens.grade.y);
    return vec4f(c * smoothstep(knee * .55, knee * 1.9, luma(c)), 1.);
}
@fragment fn fs_down(i: Screen) -> @location(0) vec4f { return vec4f(down(i.uv), 1.); }
@fragment fn fs_up(i: Screen) -> @location(0) vec4f {
    let t = 1. / vec2f(textureDimensions(source));
    var c = tap(i.uv) * 4.;
    c += (tap(i.uv + t * vec2f(1., 0.)) + tap(i.uv - t * vec2f(1., 0.)) + tap(i.uv + t * vec2f(0., 1.)) + tap(i.uv - t * vec2f(0., 1.))) * 2.;
    c += tap(i.uv + t) + tap(i.uv - t) + tap(i.uv + t * vec2f(1., -1.)) + tap(i.uv + t * vec2f(-1., 1.));
    return vec4f(c / 16., 1.);
}

// ---------------------------------------------------------------------------
// Tone and grade
// ---------------------------------------------------------------------------
// Filmic curve on brightness with hue held in place, so tiles stay red and
// meadows stay green as they approach white.
fn filmic(x: vec3f) -> vec3f {
    return clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), vec3f(0.), vec3f(1.));
}
fn tone(c: vec3f) -> vec3f {
    let each = filmic(c);
    let l = max(luma(c), 1e-5);
    let together = c * (filmic(vec3f(l)).r / l);
    let peak = max(together.r, max(together.g, together.b));
    let held = mix(together, vec3f(luma(together)), smoothstep(.8, 1.9, peak));
    return clamp(mix(each, held, .38), vec3f(0.), vec3f(1.));
}
fn encode(c: vec3f) -> vec3f {
    return select(1.055 * pow(c, vec3f(1. / 2.4)) - .055, 12.92 * c, c <= vec3f(.0031308));
}

// `z` is the depth of the pixel itself. A half-resolution stand-in would give
// pixels along an outline the shade of the wrong side and leave them serrated.
fn occlusion(uv: vec2f, z: f32) -> f32 {
    // Pick the half-resolution neighbours that lie on the same surface.
    let size = vec2f(textureDimensions(shade));
    let q = uv * size - .5;
    let b = vec2i(floor(q));
    let f = fract(q);
    var sum = 0.;
    var weight = 1e-4;
    for (var k = 0; k < 4; k++) {
        let o = vec2i(k & 1, k >> 1);
        let p = clamp(b + o, vec2i(0), vec2i(size) - 1);
        let bi = mix(1. - f.x, f.x, f32(o.x)) * mix(1. - f.y, f.y, f32(o.y));
        let w = (bi + .02) / (.02 + abs(depth_at(p) - z) / (.02 * z));
        sum += textureLoad(shade, p, 0).r * w;
        weight += w;
    }
    return sum / weight;
}

@fragment fn fs_grade(i: Screen) -> @location(0) vec4f { return graded(i, 1.); }
fn graded(i: Screen, ao: f32) -> vec4f {
    let raw = textureLoad(source, vec2i(i.at.xy), 0);
    // Alpha holds the share of skylight in the pixel. Sunlight ignores occlusion.
    let dark = ao * ao;
    var c = raw.rgb * mix(vec3f(1.), vec3f(dark, mix(dark, 1., .025), mix(dark, 1., .06)), saturate(raw.a));
    c *= lens.grade.x * 1.07;
    c += textureSampleLevel(glow, smooth_sampler, i.uv, 0.).rgb * lens.grade.w;
    // Gentle fall-off towards the corners.
    let r = (i.uv - .5) * vec2f(1., .82);
    c *= 1. - .20 * smoothstep(.12, .72, dot(r, r) * 1.9);
    var g = encode(tone(c));
    // Cooler shadows, warmer lights. Strength follows the golden hour.
    let l = luma(g);
    let split = mix(vec3f(-.010, .001, .016), vec3f(.012, .004, -.012), smoothstep(.12, .82, l));
    g += split * (.8 + .7 * lens.sun.w) * (1. - .6 * lens.grade.y);
    g = mix(vec3f(luma(g)), g, 1.05);
    // Half a code value of fixed noise hides banding in the evening sky.
    g += (grain(i.at.xy) - .5) / 255.;
    // The passes that follow read the brightness from here. The canvas must be
    // opaque: WebGL would let the page shine through.
    return vec4f(g, select(luma(clamp(g, vec3f(0.), vec3f(1.))), 1., lens.corner.w == 1.));
}

// ---------------------------------------------------------------------------
// Edge smoothing for tablets, which draw one sample per dense pixel.
// ---------------------------------------------------------------------------
fn ink(uv: vec2f) -> f32 { return textureSampleLevel(source, smooth_sampler, uv, 0.).a; }
@fragment fn fs_edges(i: Screen) -> @location(0) vec4f {
    let c = smoothed(i);
    return vec4f(c.rgb, select(c.a, 1., lens.corner.w == 2.));
}
fn smoothed(i: Screen) -> vec4f {
    let t = lens.size.zw;
    let at = vec2i(i.at.xy);
    let here = textureLoad(source, at, 0);
    let m = here.a;
    // Hairline gaps between road stones leave lone dark pixels that would sparkle.
    let e = textureLoad(source, at + vec2i(1, 0), 0); let w = textureLoad(source, at - vec2i(1, 0), 0);
    let s = textureLoad(source, at + vec2i(0, 1), 0); let n = textureLoad(source, at - vec2i(0, 1), 0);
    if m < .72 * min(min(e.a, w.a), min(s.a, n.a)) { return (e + w + s + n) * .25; }
    let nw = ink(i.uv + t * vec2f(-.5, -.5));
    let ne = ink(i.uv + t * vec2f(.5, -.5));
    let sw = ink(i.uv + t * vec2f(-.5, .5));
    let se = ink(i.uv + t * vec2f(.5, .5));
    let lo = min(m, min(min(nw, ne), min(sw, se)));
    let hi = max(m, max(max(nw, ne), max(sw, se)));
    if hi - lo < max(.028, hi * .085) { return here; }
    var dir = vec2f(-((nw + ne) - (sw + se)), (nw + sw) - (ne + se));
    let ease = max((nw + ne + sw + se) * .03125, .0078);
    dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + ease), vec2f(-6.), vec2f(6.)) * t;
    let near = .5 * (picture(i.uv + dir * (1. / 3. - .5)) + picture(i.uv + dir * (2. / 3. - .5)));
    let wide = near * .5 + .25 * (picture(i.uv - dir * .5) + picture(i.uv + dir * .5));
    return select(wide, near, wide.a < lo || wide.a > hi);
}
fn picture(uv: vec2f) -> vec4f { return textureSampleLevel(source, smooth_sampler, uv, 0.); }

// ---------------------------------------------------------------------------
// The scene is drawn a little smaller than the canvas. This pass brings it to
// full size with a filter that turns and stretches along each edge, so roofs,
// masts and letters stay crisp. After AMD's FidelityFX Super Resolution 1 (MIT).
// ---------------------------------------------------------------------------
// Brightness of twelve pixels, four by four without the corners. The eye takes
// its sharpness from brightness, so colour needs no more than a smooth tap.
struct Twelve { top: vec2f, upper: vec4f, lower: vec4f, foot: vec2f };
struct Lanczos { dir: vec2f, scale: vec2f, lobe: f32, reach: f32 };
fn weigh(k: Lanczos, x: vec4f, y: vec4f) -> vec4f {
    let a = (x * k.dir.x + y * k.dir.y) * k.scale.x;
    let b = (y * k.dir.x - x * k.dir.y) * k.scale.y;
    let d = min(a * a + b * b, vec4f(k.reach));
    let window = k.lobe * d - 1.;
    let wave = .4 * d - 1.;
    return (1.5625 * wave * wave - .5625) * window * window;
}
fn enlarge(uv: vec2f, f: vec2f, l: Twelve) -> vec4f {
    let soft = textureSampleLevel(source, smooth_sampler, uv, 0.);
    let inner = vec4f(l.upper.yz, l.lower.yz);
    let lo = min(min(inner.x, inner.y), min(inner.z, inner.w));
    let hi = max(max(inner.x, inner.y), max(inner.z, inner.w));
    // Slopes at the four middle pixels, weighed by how near each one is.
    let near = vec4f((1. - f.x) * (1. - f.y), f.x * (1. - f.y), (1. - f.x) * f.y, f.x * f.y);
    let left = vec4f(l.upper.xy, l.lower.xy);
    let right = vec4f(l.upper.zw, l.lower.zw);
    let above = vec4f(l.top, l.upper.yz);
    let below = vec4f(l.lower.yz, l.foot);
    let lean = vec2f(dot(right - left, near), dot(below - above, near));
    let steep = vec2f(dot(max(abs(right - inner), abs(inner - left)), near), dot(max(abs(below - inner), abs(inner - above)), near));
    // Open water, sky and plaster: a smooth tap already shows all there is.
    if max(steep.x, steep.y) < .006 { return vec4f(soft.rgb, 1.); }
    var dir = vec2f(1., 0.);
    if dot(lean, lean) > 1. / 32768. { dir = normalize(lean); }
    // One where the slope runs one way like an edge, zero on ridges and grain.
    let clean = saturate(abs(lean) / max(steep, vec2f(1e-5)));
    let edge = pow(dot(clean, clean) * .5, 2.);
    let stretch = 1. / max(abs(dir.x), abs(dir.y));
    let lobe = .5 - .29 * edge;
    let k = Lanczos(dir, vec2f(1. + (stretch - 1.) * edge, 1. - .5 * edge), lobe, 1. / lobe);
    let x = vec4f(-1., 0., 1., 2.) - f.x;
    let ends = vec4f(l.top, l.foot);
    let we = weigh(k, x.yzyz, vec4f(-1., -1., 2., 2.) - f.y);
    let wu = weigh(k, x, vec4f(-f.y));
    let wl = weigh(k, x, vec4f(1. - f.y));
    let one = vec4f(1.);
    let sharp = (dot(we, ends) + dot(wu, l.upper) + dot(wl, l.lower)) / (dot(we, one) + dot(wu, one) + dot(wl, one));
    let mean = (dot(ends, one) + dot(l.upper, one) + dot(l.lower, one)) / 12.;
    // Fine grain loses a little contrast on the way. Give it back away from hard edges.
    let grain_back = (sharp - mean) * .36 * (1. - smoothstep(.12, .40, hi - lo));
    return vec4f(soft.rgb + clamp(sharp, lo, hi) + grain_back - soft.a, 1.);
}
fn cell(uv: vec2f) -> vec4f {
    let q = uv * vec2f(textureDimensions(source)) - .5;
    return vec4f(floor(q), fract(q));
}
@fragment fn fs_enlarge(i: Screen) -> @location(0) vec4f {
    let c = cell(i.uv);
    let t = 1. / vec2f(textureDimensions(source));
    // The corners of four pixels each. Gather counts around them from below left.
    let nw = textureGather(3, source, smooth_sampler, c.xy * t);
    let ne = textureGather(3, source, smooth_sampler, (c.xy + vec2f(2., 0.)) * t);
    let sw = textureGather(3, source, smooth_sampler, (c.xy + vec2f(0., 2.)) * t);
    let se = textureGather(3, source, smooth_sampler, (c.xy + 2.) * t);
    return enlarge(i.uv, c.zw, Twelve(vec2f(nw.z, ne.w), vec4f(nw.xy, ne.xy), vec4f(sw.wz, se.wz), vec2f(sw.y, se.x)));
}
// WebGL 2 cannot gather.
@fragment fn fs_enlarge_plain(i: Screen) -> @location(0) vec4f {
    let c = cell(i.uv);
    let last = vec2i(textureDimensions(source)) - 1;
    var l: array<f32, 12>;
    for (var k = 0; k < 12; k++) {
        let n = array<i32, 12>(1, 2, 4, 5, 6, 7, 8, 9, 10, 11, 13, 14)[k];
        l[k] = textureLoad(source, clamp(vec2i(c.xy) + vec2i(n & 3, n >> 2u) - 1, vec2i(0), last), 0).a;
    }
    return enlarge(i.uv, c.zw, Twelve(vec2f(l[0], l[1]), vec4f(l[2], l[3], l[4], l[5]), vec4f(l[6], l[7], l[8], l[9]), vec2f(l[10], l[11])));
}
