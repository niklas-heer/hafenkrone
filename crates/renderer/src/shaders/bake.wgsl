// Paints the island's tileable materials once at startup. Everything here is
// procedural, so the game ships no extra pictures and stays sharp up close.
// Colours are stored as square roots. Alpha holds relief or leaf coverage.
// `zero` is added to loop bounds. Compilers write out loops of a known length,
// which turns the longer painters into seconds of compile time.
struct Job { layer: u32, size: f32, zero: i32, pad: u32 };
@group(0) @binding(0) var<uniform> job: Job;

struct Screen { @builtin(position) at: vec4f, @location(0) uv: vec2f };
@vertex fn vs_bake(@builtin(vertex_index) i: u32) -> Screen {
    let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
    return Screen(vec4f(p * 2. - 1., 0., 1.), vec2f(p.x, 1. - p.y));
}

fn mixbits(v: vec3u) -> vec3u {
    var x = v * 1664525u + 1013904223u;
    x.x += x.y * x.z; x.y += x.z * x.x; x.z += x.x * x.y;
    x ^= x >> vec3u(16u);
    x.x += x.y * x.z; x.y += x.z * x.x; x.z += x.x * x.y;
    return x;
}
// Random numbers for a lattice cell that wraps after `period` cells.
fn cell3(c: vec2f, period: f32, seed: u32) -> vec3f {
    // Half a cell of slack: GPUs may round a whole quotient down.
    let w = vec2u(c - period * floor((c + .5) / period));
    return vec3f(mixbits(vec3u(w, seed)) >> vec3u(8u)) / 16777216.;
}
fn gradient(p: vec2f, period: f32, seed: u32) -> f32 {
    let i = floor(p); let f = p - i;
    let u = f * f * f * (f * (f * 6. - 15.) + 10.);
    var v = array<f32, 4>(0., 0., 0., 0.);
    for (var k = 0; k < 4; k++) {
        let o = vec2f(f32(k & 1), f32(k >> 1));
        let a = cell3(i + o, period, seed).x * 6.2831853;
        v[k] = dot(vec2f(cos(a), sin(a)), f - o);
    }
    return mix(mix(v[0], v[1], u.x), mix(v[2], v[3], u.x), u.y) * 1.42;
}
fn fbm(uv: vec2f, base: f32, octaves: i32, seed: u32) -> f32 {
    var sum = 0.; var amp = .5; var f = base;
    for (var k = 0; k < octaves + job.zero; k++) {
        sum += gradient(uv * f, f, seed + u32(k)) * amp;
        amp *= .5; f *= 2.;
    }
    return sum;
}
// Nearest and second nearest feature point, plus the winner's random triple.
struct Cells { near: f32, next: f32, id: vec3f };
fn cells(p: vec2f, period: f32, seed: u32) -> Cells {
    let i = floor(p); let f = p - i;
    var r = Cells(9., 9., vec3f(0.));
    for (var y = -1; y <= 1 + job.zero; y++) { for (var x = -1; x <= 1 + job.zero; x++) {
        let o = vec2f(f32(x), f32(y));
        let h = cell3(i + o, period, seed);
        let d = length(o + h.xy - f);
        if d < r.near { r.next = r.near; r.near = d; r.id = h; }
        else if d < r.next { r.next = d; }
    } }
    return r;
}

// Clouds and wind. r = billows, g = torn edges, b = fine grain, a = broad patches
fn paint_noise(uv: vec2f) -> vec4f {
    let warp = vec2f(fbm(uv, 4., 4, 11u), fbm(uv, 4., 4, 23u)) * .09;
    let q = uv + warp;
    var puffs = 0.; var amp = .55; var f = 5.;
    for (var k = 0; k < 5 + job.zero; k++) {
        puffs += (1. - min(1., cells(q * f, f, 40u + u32(k)).near)) * amp;
        amp *= .5; f *= 2.;
    }
    let billow = fbm(q, 3., 7, 5u) * .72 + puffs * .52;
    let torn = 1. - abs(fbm(q, 6., 6, 71u)) * 2.2;
    return vec4f(saturate(billow * .95 + .16), saturate(torn), saturate(fbm(uv, 32., 4, 91u) * .9 + .5),
        saturate(fbm(uv, 2., 4, 131u) * 1.05 + .5));
}

// r = lace that clings to waves, g = small bubbles, b = caustic web, a = sand ripples
fn paint_foam(uv: vec2f) -> vec4f {
    let warp = vec2f(fbm(uv, 5., 4, 211u), fbm(uv, 5., 4, 223u)) * .055;
    let q = uv + warp;
    let big = cells(q * 9., 9., 301u);
    let mid = cells(q * 21., 21., 303u);
    let fine = cells(q * 48., 48., 305u);
    let wall = 1. - smoothstep(.0, .17, big.next - big.near);
    let web = 1. - smoothstep(.0, .24, mid.next - mid.near);
    let froth = 1. - smoothstep(.0, .4, fine.next - fine.near);
    let gate = smoothstep(-.30, .28, fbm(uv, 4., 4, 317u));
    let lace = saturate(max(wall * (.55 + .45 * gate), web * gate * .85) * (.62 + .5 * froth) + froth * gate * .22);
    // Folded light: two warped cell walls multiplied into bright knots.
    let w2 = vec2f(fbm(uv, 3., 3, 401u), fbm(uv, 3., 3, 409u)) * .11;
    let c1 = cells((uv + w2) * 7., 7., 431u);
    let c2 = cells((uv - w2.yx) * 8., 8., 433u);
    let knot = pow(saturate(1. - (c1.next - c1.near) * 1.35), 5.) + pow(saturate(1. - (c2.next - c2.near) * 1.35), 5.);
    let wave = sin((uv.y * 26. + fbm(uv, 3., 4, 451u) * 5.5) * 6.2831853);
    return vec4f(lace, froth, saturate(knot * .62), .5 + .5 * wave);
}

struct Paint { color: vec3f, height: f32 };

fn grass(uv: vec2f, dry: f32, seed: u32) -> Paint {
    let clump = fbm(uv, 7., 4, seed);
    var p = Paint(mix(vec3f(.055, .092, .026), vec3f(.11, .10, .045), dry * .8) * (1. + clump * .5), 0.);
    // Short soil and moss shows between tufts, then layers of bent blades on top.
    for (var layer = 0; layer < 7 + job.zero; layer++) {
        let n = 40. + f32(layer % 3) * 9.;
        let q = uv * n; let i = floor(q); let f = q - i;
        let lift = f32(layer + 1) / 7.;
        for (var y = -2; y <= 2 + job.zero; y++) { for (var x = -2; x <= 2 + job.zero; x++) {
            let o = vec2f(f32(x), f32(y));
            let h = cell3(i + o, n, seed + 17u * u32(layer + 1));
            let g = cell3(i + o, n, seed + 17u * u32(layer + 1) + 7u);
            let rel = f - o - h.xy;
            let len = mix(.9, 1.75, g.x) * mix(1., 1.2, dry);
            // Most blades end before this spot, however they bend.
            if dot(rel, rel) > (len + .25) * (len + .25) { continue; }
            let whorl = fbm((i + o) / n, 5., 2, seed + 3u) * 5.;
            let a = h.z * 3.4 + whorl;
            let dir = vec2f(cos(a), sin(a));
            let t = clamp(dot(rel, dir) / len, 0., 1.);
            let bend = dir.yx * vec2f(-1., 1.) * (t * t * (g.y - .5) * .9);
            let d = length(rel - dir * t * len - bend);
            let width = mix(.105, .02, t * t);
            if d < width {
                let round = sqrt(max(0., 1. - (d / width) * (d / width)));
                let hue = g.z;
                var tip = mix(vec3f(.205, .345, .068), vec3f(.31, .405, .098), hue);
                tip = mix(tip, mix(vec3f(.43, .39, .17), vec3f(.55, .47, .24), hue), saturate(dry * 1.15 * smoothstep(.25, .9, h.y + dry * .5)));
                let base = mix(vec3f(.07, .125, .032), vec3f(.14, .13, .055), dry);
                let c = mix(base, tip, smoothstep(0., .85, t)) * (.72 + .36 * round) * (.8 + .32 * lift);
                p = Paint(c * (1. + clump * .28), saturate(lift * .55 + t * .4 + round * .05));
            }
        } }
    }
    return p;
}

// Fallen leaves, needles and moss.
fn litter(uv: vec2f) -> Paint {
    let moss = smoothstep(-.05, .3, fbm(uv, 5., 5, 601u));
    let grit = fbm(uv, 40., 3, 607u);
    var p = Paint(mix(vec3f(.085, .062, .034), vec3f(.082, .12, .032), moss) * (1. + grit), .1 + moss * .22 + grit * .08);
    for (var layer = 0; layer < 5 + job.zero; layer++) {
        let n = 26. + f32(layer) * 7.;
        let q = uv * n; let i = floor(q); let f = q - i;
        for (var y = -1; y <= 1 + job.zero; y++) { for (var x = -1; x <= 1 + job.zero; x++) {
            let o = vec2f(f32(x), f32(y));
            let h = cell3(i + o, n, 620u + u32(layer));
            let g = cell3(i + o, n, 640u + u32(layer));
            if g.x > .62 - moss * .22 { continue; }
            let a = h.z * 6.2831853;
            let r = f - o - h.xy;
            let l = vec2f(dot(r, vec2f(cos(a), sin(a))), dot(r, vec2f(-sin(a), cos(a)))) / mix(.24, .44, g.y);
            let edge = l.x * l.x + pow(abs(l.y) * (1.9 + .8 * l.x), 1.6);
            if edge < 1. {
                let rib = 1. - .3 * (1. - smoothstep(0., .09, abs(l.y)));
                var c = mix(vec3f(.20, .115, .05), vec3f(.30, .19, .075), g.z);
                c = mix(c, vec3f(.125, .15, .045), step(.76, g.z));
                p = Paint(c * rib * (.62 + .5 * edge), .35 + .1 * f32(layer) + .15 * (1. - edge));
            }
        } }
    }
    return p;
}

fn sand(uv: vec2f) -> Paint {
    let soft = fbm(uv, 4., 5, 701u);
    let ripple = sin((uv.y * 19. + uv.x * 4. + fbm(uv, 3., 4, 709u) * 4.6) * 6.2831853);
    let grain = cell3(floor(uv * job.size * .5), job.size * .5, 711u);
    var h = .45 + ripple * .16 * smoothstep(-.35, .3, soft) + soft * .3;
    var c = vec3f(.62, .505, .335) * (1. + soft * .16 + (grain.x - .5) * .13 + ripple * .035);
    c = mix(c, vec3f(.44, .35, .235), step(.955, grain.y) * .5);
    // Pebbles and shell chips lie where the last tide sorted them.
    let sorted = smoothstep(.02, .26, fbm(uv, 3., 4, 741u));
    for (var k = 0u; k < 2u + u32(job.zero); k++) {
        let n = 22. + 27. * f32(k);
        let s = cells(uv * n, n, 721u + k);
        let r = (.05 + .11 * s.id.x * s.id.x) * (.5 + .5 * sorted);
        let here = s.id.z > 1.02 - .34 * sorted;
        if here && s.near < r {
            let dome = sqrt(1. - (s.near / r) * (s.near / r));
            let shade = mix(vec3f(.40, .36, .31), vec3f(.68, .60, .48), s.id.y);
            c = shade * (.74 + .3 * dome); h = max(h, .5) + dome * .16;
        } else if here && s.near < r * 1.4 { c *= .88; }
    }
    return Paint(c, saturate(h));
}

fn rock(uv: vec2f) -> Paint {
    let warp = vec2f(fbm(uv, 4., 5, 801u), fbm(uv, 4., 5, 807u)) * .16;
    let a = cells((uv + warp) * 3., 3., 811u);
    // Only some joints have opened. The rest barely show.
    let open = smoothstep(.02, .22, fbm(uv, 3., 3, 815u));
    let crack = 1. - (1. - smoothstep(.0, .035, a.next - a.near)) * open;
    let bed = fbm(uv + warp * .5, 5., 5, 817u);
    let grain = fbm(uv, 28., 4, 821u);
    let fleck = cells(uv * 70., 70., 823u);
    let mica = smoothstep(.72, .95, fleck.id.x) * (1. - smoothstep(.2, .55, fleck.near));
    let ink = smoothstep(.75, .95, fleck.id.y) * (1. - smoothstep(.2, .55, fleck.near));
    let lichen = smoothstep(.20, .30, fbm(uv, 7., 5, 831u) + grain * .12);
    let h = saturate(.5 + bed * .9 + (a.id.x - .5) * .16 + grain * .24) * mix(.55, 1., crack);
    var c = mix(vec3f(.205, .19, .17), vec3f(.345, .32, .275), saturate(.5 + bed * 1.2 + (a.id.x - .5) * .22 + grain * .4));
    c = c * mix(.62, 1., crack) + vec3f(.10, .095, .085) * mica - vec3f(.07) * ink;
    c = mix(c, vec3f(.33, .335, .22), lichen * .34);
    return Paint(max(c, vec3f(.02)), h);
}

// A spray of leaves on a card. r = brightness, g = warmth, b = depth, a = coverage
fn leaves(uv: vec2f) -> vec4f {
    var out = vec4f(.34, .5, .0, 0.);
    for (var k = 0u; k < 128u + u32(job.zero); k++) {
        let h = vec3f(mixbits(vec3u(k, 907u, 3u)) >> vec3u(8u)) / 16777216.;
        let g = vec3f(mixbits(vec3u(k, 911u, 5u)) >> vec3u(8u)) / 16777216.;
        // Fill the disc evenly, then turn each leaf outward and let it droop.
        let ring = sqrt((f32(k) + .5) / 128.);
        let a = f32(k) * 2.3999632 + h.x * .7;
        let order = 1. - ring;
        let centre = vec2f(.5) + vec2f(cos(a), sin(a)) * ring * .405;
        let turn = a + (h.y - .5) * 1.9;
        let axis = vec2f(cos(turn), sin(turn));
        let r = uv - centre;
        let size = mix(.060, .092, h.z);
        let l = vec2f(dot(r, axis), dot(r, vec2f(-axis.y, axis.x))) / size;
        // Pointed oval with a slightly wavy margin.
        let half = .52 * sqrt(max(0., 1. - l.x * l.x)) * (1. - .28 * l.x) * (1. + .07 * sin(l.x * 17.));
        if abs(l.x) < 1. && abs(l.y) < half {
            let rib = 1. - .22 * (1. - smoothstep(.0, .06, abs(l.y)));
            let vein = 1. - .07 * step(.55, fract(l.x * 5. + abs(l.y) * 3.));
            let fold = .88 + .24 * sign(l.y) * (h.x - .5);
            let bright = mix(.62, 1., g.x) * rib * vein * fold * (.82 + .2 * l.x);
            let depth = g.y * .55 + ring * .45;
            if depth >= out.b || out.a < .5 { out = vec4f(bright, g.z, depth, 1.); }
        }
    }
    return out;
}

// Needle sprays fan out from a drooping twig.
fn needles(uv: vec2f) -> vec4f {
    var out = vec4f(.3, .5, 0., 0.);
    for (var k = 0u; k < 9u + u32(job.zero); k++) {
        let h = vec3f(mixbits(vec3u(k, 931u, 9u)) >> vec3u(8u)) / 16777216.;
        let side = select(-1., 1., (k & 1u) == 0u);
        let along = f32(k) / 8.;
        let root = vec2f(.5, .97 - along * .62);
        var dir = normalize(vec2f(side * mix(1.15, .5, along), -.62 - .3 * h.x));
        if k == 8u { dir = vec2f(.02, -1.); }
        let len = mix(.47, .30, along) * (.88 + .24 * h.y);
        let r = uv - root;
        let x = dot(r, dir);
        let perp = vec2f(-dir.y, dir.x);
        let y = dot(r, perp) + x * x * side * .35;
        if x < -.02 || x > len + .05 { continue; }
        let t = clamp(x / len, 0., 1.);
        if abs(y) < .0075 * (1.3 - t) && x < len { out = vec4f(.36, .95, .4, 1.); }
        // Individual needles lean forward along the twig.
        let slant = x - abs(y) * 1.05;
        let id = floor(slant * 74.);
        let n = cell3(vec2f(id, f32(k) * 2. + step(0., y)), 512., 947u);
        let reach = .088 * (1. - .62 * t) * (.72 + .5 * n.x);
        let core = abs(fract(slant * 74.) - .5);
        if abs(y) < reach && slant > 0. && slant < len && core < .36 * (1. - .7 * abs(y) / reach) {
            let depth = .35 + .5 * h.z + .2 * n.y;
            if depth >= out.b || out.a < .5 {
                out = vec4f(mix(.55, 1., n.y) * (.68 + .42 * abs(y) / reach), n.z, depth, 1.);
            }
        }
    }
    return out;
}

fn pack(p: Paint) -> vec4f { return vec4f(sqrt(saturate(p.color)), p.height); }
// Four samples keep thin blades and leaf edges from breaking up.
const SAMPLES = 4;
fn nudge(k: i32) -> vec2f {
    let e = .25 / job.size;
    let turn = f32((k & 1) * 2 - 1);
    return select(vec2f(1., .4) * turn, vec2f(-.4, 1.) * turn, k >= 2) * e;
}

// One entry point per material, each calling its painter in a single place.
// Drivers inline every call. All materials in one program took 20 s to compile.
@fragment fn fs_noise(i: Screen) -> @location(0) vec4f { return paint_noise(i.uv + nudge(0)); }
@fragment fn fs_foam(i: Screen) -> @location(0) vec4f { return paint_foam(i.uv + nudge(0)); }
@fragment fn fs_grass(i: Screen) -> @location(0) vec4f {
    let dry = job.layer == 3u;
    var sum = vec4f(0.);
    for (var k = 0; k < SAMPLES + job.zero; k++) { sum += pack(grass(i.uv + nudge(k), select(0., .85, dry), select(501u, 551u, dry))); }
    return sum * .25;
}
@fragment fn fs_litter(i: Screen) -> @location(0) vec4f {
    var sum = vec4f(0.);
    for (var k = 0; k < SAMPLES + job.zero; k++) { sum += pack(litter(i.uv + nudge(k))); }
    return sum * .25;
}
@fragment fn fs_sand(i: Screen) -> @location(0) vec4f {
    var sum = vec4f(0.);
    for (var k = 0; k < SAMPLES + job.zero; k++) { sum += pack(sand(i.uv + nudge(k))); }
    return sum * .25;
}
@fragment fn fs_rock(i: Screen) -> @location(0) vec4f {
    var sum = vec4f(0.);
    for (var k = 0; k < SAMPLES + job.zero; k++) { sum += pack(rock(i.uv + nudge(k))); }
    return sum * .25;
}
// Keep leaf colour out of the empty background.
fn cutout(sum: vec4f) -> vec4f {
    return vec4f(select(vec3f(.62, .5, .2), sum.rgb / max(sum.a, .001), sum.a > 0.), sum.a * .25);
}
@fragment fn fs_leaves(i: Screen) -> @location(0) vec4f {
    var sum = vec4f(0.);
    for (var k = 0; k < SAMPLES + job.zero; k++) { let s = leaves(i.uv + nudge(k)); sum += vec4f(s.rgb * s.a, s.a); }
    return cutout(sum);
}
@fragment fn fs_needles(i: Screen) -> @location(0) vec4f {
    var sum = vec4f(0.);
    for (var k = 0; k < SAMPLES + job.zero; k++) { let s = needles(i.uv + nudge(k)); sum += vec4f(s.rgb * s.a, s.a); }
    return cutout(sum);
}
