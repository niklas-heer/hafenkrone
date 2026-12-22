// Adds up a few dozen wind waves into one tile of surface slopes. Every wave
// fits the tile a whole number of times and moves at its own natural speed.
const WAVES = 32;
struct Spectrum { swell: array<vec4f, WAVES>, chop: array<vec4f, WAVES> }; // cycles x, y, phase, slope
@group(0) @binding(0) var<uniform> spectrum: Spectrum;

struct Screen { @builtin(position) at: vec4f, @location(0) uv: vec2f };
@vertex fn vs_waves(@builtin(vertex_index) i: u32) -> Screen {
    let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
    return Screen(vec4f(p * 2. - 1., 0., 1.), vec2f(p.x, 1. - p.y));
}
fn slope(w: vec4f, uv: vec2f) -> vec2f {
    let a = dot(w.xy, uv) * 6.2831853 + w.z;
    // Slightly sharper crests than troughs.
    return normalize(w.xy) * (w.w * (cos(a) - .16 * sin(2. * a)));
}
@fragment fn fs_waves(i: Screen) -> @location(0) vec4f {
    var s = vec4f(0.);
    for (var k = 0; k < WAVES; k++) {
        s += vec4f(slope(spectrum.swell[k], i.uv), slope(spectrum.chop[k], i.uv));
    }
    return select(s / 8. + .5, s, HDR_OUT);
}
