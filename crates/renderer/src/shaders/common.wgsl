struct LiveFrame {
    vp: mat4x4f,
    inv_vp: mat4x4f,
    light_vp: mat4x4f,
    camera_pos: vec4f,      // xyz = camera world pos, w = seconds
    sun_dir: vec4f,         // xyz = dir toward sun (unit), w = key_intensity
    key_color: vec4f,       // rgb = linear key color, w = night_factor
    hemi_sky: vec4f,        // rgb = linear hemi sky, w = hemi_intensity
    hemi_ground: vec4f,     // rgb = linear hemi ground, w = exposure
    fill_dir: vec4f,        // xyz = dir toward fill light (unit), w = fill_intensity
    fill_color: vec4f,      // rgb = linear fill color, w = fog_density
    fog_color: vec4f,       // rgb = linear fog color, w = shadow_normal_bias
    sky_horizon: vec4f,     // rgb = linear sky horizon, w = shadow_bias
    sky_haze: vec4f,        // rgb = linear sky haze, w = foam_opacity_scale
    sky_zenith: vec4f,      // rgb = linear sky zenith, w = sky_glow_strength
    sky_glow: vec4f,        // rgb = linear sky glow color, w = water_emissive_intensity
    water_tint: vec4f,      // rgb = linear water tint, w = paving_layer
    window_emissive: vec4f, // rgb = linear window emissive, w = window_emissive_intensity
    island_info: vec4f,     // x = map_w, y = map_h, z = seed_off_x, w = seed_off_z
    foam_color: vec4f,      // rgb = linear foam color, w = water_layer
    water_emissive: vec4f,  // rgb = linear water emissive, w = shadow_texel_size
    street_focus: vec4f,    // xyz = followed traveller, w = view depth (0 = not following)
    beacon: vec4f, // world-space light position and animated intensity
    season: vec4f, // rgb = meadow tint, w = frost
};

@group(0) @binding(0) var<uniform> live: LiveFrame;
@group(0) @binding(1) var tex_array: texture_2d_array<f32>;
@group(0) @binding(2) var tex_sampler: sampler;
@group(0) @binding(3) var shadow_map: texture_depth_2d;
@group(0) @binding(4) var shadow_sampler: sampler_comparison;
@group(0) @binding(5) var ground_wear: texture_2d<f32>;
@group(0) @binding(6) var wear_sampler: sampler;
@group(0) @binding(7) var materials: texture_2d_array<f32>; // painted by bake.wgsl
@group(0) @binding(8) var coast_map: texture_2d<f32>;       // r = smoothed ground height, g = tiles to land
@group(0) @binding(9) var sea_waves: texture_2d<f32>;       // slopes: rg = swell, ba = wind chop

@group(0) @binding(10) var lamp_map: texture_2d<f32>;       // light from windows and lamps, seen from above

const CLOUDS = 0; const FOAM = 1; const GRASS = 2; const DRY = 3; const LITTER = 4;
const SAND = 5; const ROCK = 6; const LEAVES = 7; const NEEDLES = 8;

fn to_clip(vp: mat4x4f, pos: vec3f) -> vec4f {
    let p = vp * vec4f(pos, 1.0);
    return vec4f(p.xy, 0.5 * (p.z + p.w), p.w);
}

fn aces_srgb(linear_rgb: vec3f) -> vec3f {
    let x = max(linear_rgb * live.hemi_ground.w, vec3f(0.0));
    let mapped = clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), vec3f(0.0), vec3f(1.0));
    return select(
        1.055 * pow(mapped, vec3f(1.0 / 2.4)) - 0.055,
        12.92 * mapped,
        mapped <= vec3f(0.0031308),
    );
}

fn luminance(c: vec3f) -> f32 { return dot(c, vec3f(.2126, .7152, .0722)); }

// Skylight in the last shaded surface. Ambient occlusion only darkens this part.
var<private> skylight: vec3f;

// Light leaves the scene shaders linear. Without a post pass, tone map here.
fn present(linear_rgb: vec3f) -> vec3f {
    if HDR_OUT { return min(linear_rgb, vec3f(48.)); }
    return aces_srgb(linear_rgb);
}
// Colours picked for the screen, such as rings and markers, skip the lighting.
fn present_flat(rgb: vec3f) -> vec3f {
    let c = max(rgb, vec3f(0.));
    if HDR_OUT { return c * 1.15 / max(live.hemi_ground.w, .1); }
    return pow(c, vec3f(1. / 2.2));
}
fn solid(lit: vec3f, world_pos: vec3f) -> vec4f {
    let wet = immerse(lit, world_pos);
    let clear = 1. - fog_amount(world_pos);
    var color = wet.rgb;
    if clear < .998 { color = mix(haze(world_pos - live.camera_pos.xyz), color, clear); }
    if !HDR_OUT { return vec4f(aces_srgb(color), 1.); }
    let share = luminance(skylight) * clear * wet.a;
    return vec4f(present(color), clamp(share / max(luminance(color), 1e-4), 0., 1.));
}

fn fog_amount(world_pos: vec3f) -> f32 {
    // Haze hugs the sea. Looking steeply down from high up stays clear.
    let ray = world_pos - live.camera_pos.xyz;
    let far = length(ray);
    let steep = saturate(-ray.y / max(far, .01));
    let d = far * live.fill_color.w * mix(1., .38, smoothstep(.22, .72, steep));
    // The sea ends in a circle. It has to melt into the sky before that shows.
    let rim = smoothstep(150., 306., length(world_pos.xz - live.island_info.xy * .5));
    return 1. - exp(-d * d) * (1. - rim * rim * (1. - steep));
}

// Distant land and sea fade into the exact colour of the sky behind them.
fn haze(ray: vec3f) -> vec3f {
    let flat = normalize(vec3f(ray.x, 0., ray.z) + vec3f(1e-5, 0., 0.));
    let toward = max(0., dot(flat, normalize(vec3f(live.sun_dir.x, 0., live.sun_dir.z) + vec3f(1e-5, 0., 0.))));
    let low = max(0., 1. - live.sun_dir.y * 1.4);
    return live.sky_horizon.rgb + live.sky_glow.rgb * (live.sky_zenith.w * low * (.30 * pow(toward, 3.) + .55 * pow(toward, 14.) + 1.1 * pow(toward, 90.)));
}

fn apply_fog(color: vec3f, world_pos: vec3f) -> vec3f {
    return mix(color, haze(world_pos - live.camera_pos.xyz), fog_amount(world_pos));
}

// ---------------------------------------------------------------------------
// Sea water. The seabed, quays and hulls below the surface are tinted here, so
// the surface pass only adds what reflects from it.
// ---------------------------------------------------------------------------
fn coast_at(p: vec2f) -> vec2f {
    return textureSampleLevel(coast_map, wear_sampler, (p + 8.5) / (live.island_info.xy + 16.), 0.).rg;
}
// Optical thickness of the water. The model's seabed is shallow, so the open
// sea and the edge of the map count as much deeper than they are.
fn offshore(p: vec2f, off_shore: f32) -> f32 {
    // Banks reach far out in one place and drop off steeply in the next.
    let banks = textureSampleLevel(materials, tex_sampler, p / 71. + .13, CLOUDS, 2.);
    let reach = mix(.42, 2.6, smoothstep(.34, .64, banks.a * .7 + banks.r * .35));
    let bars = (textureSampleLevel(materials, tex_sampler, TURN_B * p / 23., CLOUDS, 2.).r - .5) * 3.4 * smoothstep(1., 4., off_shore);
    let off = max(0., off_shore + bars) * reach;
    let rim = min(p, live.island_info.xy - 1. - p);
    let far = 1. - smoothstep(.5, 6., min(rim.x, rim.y));
    return 4.6 * smoothstep(1.2, 9.5, off) + 5. * far * far;
}
fn sea_light() -> vec3f {
    // Moonlight hardly reaches below the surface.
    return mix(1., .34, live.key_color.w)
        * (live.hemi_sky.rgb * live.hemi_sky.w * .30 + live.key_color.rgb * live.sun_dir.w * .40 * (.25 + .75 * max(live.sun_dir.y, 0.)));
}
fn sea_body(path: f32) -> vec3f {
    // Winter takes the tropics out of the shallows.
    let cold = saturate(live.season.w * 2.6);
    let shelf = mix(mix(vec3f(.046, .165, .135), vec3f(.017, .100, .118), smoothstep(.3, 2.4, path)),
        mix(vec3f(.052, .108, .108), vec3f(.021, .066, .082), smoothstep(.3, 2.2, path)), cold);
    return mix(shelf, mix(vec3f(.0055, .041, .073), vec3f(.012, .038, .054), cold), smoothstep(1.4, 5.6, path)) * sea_light();
}
// rgb = tinted colour, a = share of the original light that is left
fn immerse(color: vec3f, pos: vec3f) -> vec4f {
    if pos.y > -.004 { return vec4f(color, 1.); }
    let coast = coast_at(pos.xz);
    let view = normalize(live.camera_pos.xyz - pos);
    let slant = sqrt(1. - (1. - view.y * view.y) * .565);
    // The mapped depth is smoother than the seabed mesh and hides its steps.
    let deep = mix(-pos.y, max(-coast.r, 0.), smoothstep(.10, .28, -pos.y));
    // The Baltic is greenish and never crystal clear. At night it closes up.
    let path = (deep * (1. + 1. / slant) + offshore(pos.xz, coast.g)) * (1. + 1.8 * live.key_color.w);
    let pass_light = exp(-path * vec3f(1.75, .52, .66));
    return vec4f(color * pass_light + sea_body(path) * (1. - pass_light), pass_light.g);
}

// Slopes of the wave field at a point. The second pair hides the tiling.
fn wave_texel(t: vec4f) -> vec4f { return select((t - .5) * 8., t, HDR_OUT); }
const TURN_A = mat2x2f(.8829, .4695, -.4695, .8829);
const TURN_B = mat2x2f(.9553, -.2955, .2955, .9553);
fn swell_at(p: vec2f, dx: vec2f, dy: vec2f) -> vec2f {
    let a = wave_texel(textureSampleGrad(sea_waves, tex_sampler, p / 24., dx / 24., dy / 24.)).xy;
    let b = wave_texel(textureSampleGrad(sea_waves, tex_sampler, TURN_A * p / 14.3 + .37, dx / 14.3, dy / 14.3)).xy;
    return a + (b * TURN_A) * .62;
}
fn chop_at(p: vec2f, dx: vec2f, dy: vec2f) -> vec2f {
    let a = wave_texel(textureSampleGrad(sea_waves, tex_sampler, p / 5.6, dx / 5.6, dy / 5.6)).zw;
    let b = wave_texel(textureSampleGrad(sea_waves, tex_sampler, TURN_B * p / 8.9 + .61, dx / 8.9, dy / 8.9)).zw;
    return a * .8 + (b * TURN_B) * .75;
}

// ---------------------------------------------------------------------------
// Sky. The dome, the water and the haze all read the same colours.
// ---------------------------------------------------------------------------
fn sky_clear(d: vec3f) -> vec3f {
    let h = max(0., d.y);
    let facing = clamp(dot(d, live.sun_dir.xyz), 0., 1.);
    let lift = smoothstep(0., .10, h);
    let low = mix(haze(d), live.sky_haze.rgb, lift);
    var sky = mix(low, live.sky_zenith.rgb, smoothstep(.02, .62, h));
    let f2 = facing * facing; let f4 = f2 * f2; let f16 = f4 * f4 * f4 * f4;
    sky += live.sky_glow.rgb * live.sky_zenith.w * (f4 * .30 + f16 * .42) * lift;
    return sky;
}
fn cloud_field(uv: vec2f, lod: f32) -> f32 {
    let t = live.camera_pos.w;
    let big = textureSampleLevel(materials, tex_sampler, uv + vec2f(t * .0007, t * .0004), CLOUDS, lod);
    let small = textureSampleLevel(materials, tex_sampler, uv * 3.1 + vec2f(t * .0013, -t * .0005), CLOUDS, lod + 1.);
    return big.r * .72 + big.a * .34 + (small.r - .5) * .22 - .02;
}
fn sky_at(d: vec3f, lod: f32) -> vec3f {
    let h = max(0., d.y);
    var sky = sky_clear(d);
    let uv = d.xz * (.115 / (h + .13));
    let body = cloud_field(uv, lod);
    // Rough water blurs the clouds it mirrors, so their edges open up.
    let blur = saturate(lod * .22);
    let cover = smoothstep(mix(.49, .36, blur), mix(.70, .92, blur), body) * smoothstep(.015, .16, h) * (1. - .25 * blur);
    if cover > .002 {
        // One step towards the sun shades the far side of each cloud.
        let ahead = cloud_field(uv + live.sun_dir.xz * .035, lod + 1.);
        let thick = saturate((body - .50) * 2.8);
        let lit = saturate(1. - (ahead - .47) * 2.2);
        let day = 1. - live.key_color.w;
        let top = mix(live.sky_haze.rgb * 1.05, live.key_color.rgb * (.55 + .30 * live.sun_dir.w), .62 * day);
        let base = mix(live.sky_haze.rgb, live.sky_zenith.rgb, .35) * mix(.75, .82, day);
        let cloud = mix(base, top, lit * (1. - .45 * thick) + .12);
        let edge = pow(clamp(dot(d, live.sun_dir.xyz), 0., 1.), 10.) * (1. - thick);
        sky = mix(sky, cloud + live.sky_glow.rgb * live.sky_zenith.w * edge, cover * mix(.55, .92, day));
    }
    return sky;
}

fn hash21(p_in: vec2f) -> f32 {
    var p = fract(p_in * vec2f(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
}

fn value_noise(p: vec2f) -> f32 {
    let i = floor(p);
    let f = fract(p);
    let u = f * f * (3.0 - 2.0 * f);
    let a = hash21(i);
    let b = hash21(i + vec2f(1.0, 0.0));
    let c = hash21(i + vec2f(0.0, 1.0));
    let d = hash21(i + vec2f(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

fn hash31(p: vec3f) -> f32 {
    let q = fract(p * vec3f(0.1031, 0.1030, 0.0973));
    let r = q + dot(q, q.yxz + 33.33);
    return fract((r.x + r.y) * r.z);
}

fn value_noise3(p: vec3f) -> f32 {
    let i = floor(p);
    let f = fract(p);
    let u = f * f * (3.0 - 2.0 * f);
    let n000 = hash31(i + vec3f(0.0, 0.0, 0.0));
    let n100 = hash31(i + vec3f(1.0, 0.0, 0.0));
    let n010 = hash31(i + vec3f(0.0, 1.0, 0.0));
    let n110 = hash31(i + vec3f(1.0, 1.0, 0.0));
    let n001 = hash31(i + vec3f(0.0, 0.0, 1.0));
    let n101 = hash31(i + vec3f(1.0, 0.0, 1.0));
    let n011 = hash31(i + vec3f(0.0, 1.0, 1.0));
    let n111 = hash31(i + vec3f(1.0, 1.0, 1.0));
    let nx00 = mix(n000, n100, u.x);
    let nx10 = mix(n010, n110, u.x);
    let nx01 = mix(n001, n101, u.x);
    let nx11 = mix(n011, n111, u.x);
    return mix(mix(nx00, nx10, u.y), mix(nx01, nx11, u.y), u.z);
}

// 8-tap Vogel-disk PCF with hardware 2x2 bilinear comparison sampling (32 depth taps).
// The four outer taps go first. Where they agree, the pixel is clear of any edge.
// Always uses textureSampleCompareLevel so callers can skip back-lit / night pixels safely.
fn sample_shadow(world_pos: vec3f, normal: vec3f) -> f32 {
    if live.sun_dir.w <= 0.001 {
        return 1.0;
    }
    let sun_l = live.sun_dir.xyz;
    let ndl = max(dot(normal, sun_l), 0.0);
    let slope_bias = live.fog_color.w * (0.35 + 0.75 * (1.0 - ndl));
    let biased = world_pos + normal * slope_bias;
    let clip = live.light_vp * vec4f(biased, 1.0);
    let inv_w = 1.0 / max(abs(clip.w), 1e-5);
    let ndc = clip.xyz * inv_w;
    let uv = vec2f(ndc.x * 0.5 + 0.5, 0.5 - ndc.y * 0.5);
    let depth = 0.5 * (ndc.z + 1.0) - live.sky_horizon.w;
    let edge = max(abs(uv.x - 0.5), abs(uv.y - 0.5));
    if edge >= 0.50 || depth <= 0.0 || depth >= 1.0 {
        return 1.0;
    }

    let texel = live.water_emissive.w;
    let radius = 1.15 * texel;
    let clamped_d = clamp(depth, 0.0, 1.0);
    let lo = vec2f(0.0005);
    let hi = vec2f(0.9995);
    var acc = 0.0;
    acc += textureSampleCompareLevel(shadow_map, shadow_sampler, clamp(uv + vec2f(-0.74, -0.14) * radius, lo, hi), clamped_d);
    acc += textureSampleCompareLevel(shadow_map, shadow_sampler, clamp(uv + vec2f(0.55, -0.63) * radius, lo, hi), clamped_d);
    acc += textureSampleCompareLevel(shadow_map, shadow_sampler, clamp(uv + vec2f(-0.18, 0.88) * radius, lo, hi), clamped_d);
    acc += textureSampleCompareLevel(shadow_map, shadow_sampler, clamp(uv + vec2f(0.49, 0.45) * radius, lo, hi), clamped_d);
    if acc > 0.004 && acc < 3.996 {
        acc += textureSampleCompareLevel(shadow_map, shadow_sampler, clamp(uv + vec2f(0.25, 0.0) * radius, lo, hi), clamped_d);
        acc += textureSampleCompareLevel(shadow_map, shadow_sampler, clamp(uv + vec2f(-0.32, 0.29) * radius, lo, hi), clamped_d);
        acc += textureSampleCompareLevel(shadow_map, shadow_sampler, clamp(uv + vec2f(0.05, -0.56) * radius, lo, hi), clamped_d);
        acc += textureSampleCompareLevel(shadow_map, shadow_sampler, clamp(uv + vec2f(-0.52, -0.82) * radius, lo, hi), clamped_d);
        acc *= 0.5;
    }
    let pcf = acc * 0.25;

    // Smoothly fade shadows out at the outer edge of the orthographic shadow box.
    let fade = 1.0 - smoothstep(0.44, 0.50, edge);
    return mix(1.0, pcf, fade);
}

// Green leaves that the forest paint does not reach still follow the year.
// Conifers are bluer and keep their colour.
fn turn_leaves(c: vec3f) -> vec3f {
    let broad = smoothstep(.62, .42, c.b / max(c.g, .001)) * smoothstep(1.02, 1.20, c.g / max(c.r, .001));
    let l = luminance(c);
    let autumn = smoothstep(1.04, 1.28, live.season.r);
    let winter = saturate(live.season.w * 2.6);
    var out = mix(c, l * vec3f(1.95, .82, .20), broad * autumn * .85);
    return mix(out, l * vec3f(1.45, .90, .52), broad * winter * .9);
}

fn safe_normalize(v: vec3f) -> vec3f {
    let len = length(v);
    return select(vec3f(0.0, 1.0, 0.0), v / len, len > 1e-4);
}

fn lamp_tap(uv: vec2f) -> f32 {
    let v = textureSampleLevel(lamp_map, wear_sampler, uv, 0.).r;
    return v * v * 2.5;
}
// Warm pools below windows and street lamps. The slope of the map tells walls
// which side the light comes from.
fn lamp_light(pos: vec3f, n: vec3f) -> vec3f {
    let dusk = live.key_color.w;
    if dusk < .02 { return vec3f(0.); }
    // 18 tiles of sea lie around the map, see SEA in lamps.rs.
    let size = max(live.island_info.xy, vec2f(1.)) + 36.;
    let uv = (pos.xz + 18.5) / size;
    let e = .3 / size;
    let here = lamp_tap(uv);
    let slope = vec2f(lamp_tap(uv + vec2f(e.x, 0.)) - lamp_tap(uv - vec2f(e.x, 0.)),
        lamp_tap(uv + vec2f(0., e.y)) - lamp_tap(uv - vec2f(0., e.y)));
    let away = dot(slope, n.xz) / (length(slope) + .06);
    let facing = mix(.55 + .6 * away, 1., max(n.y, 0.) * .8);
    let rise = max(0., pos.y - .55);
    return vec3f(1., .52, .19) * here * max(facing, 0.) * dusk * .60 / (1. + rise * rise * 1.3);
}

fn shade_surface(
    albedo: vec3f,
    normal: vec3f,
    world_pos: vec3f,
    roughness: f32,
    metallic: f32,
    shadow: f32,
    wrap_foliage: f32,
) -> vec3f {
    let n = safe_normalize(normal);
    let sun_l = live.sun_dir.xyz;
    let fill_l = live.fill_dir.xyz;
    let v = normalize(live.camera_pos.xyz - world_pos);

    let ndl_raw = dot(n, sun_l);
    let ndl = select(
        max(ndl_raw, 0.0),
        max((ndl_raw + 0.28) / 1.28, 0.0),
        wrap_foliage > 0.5,
    );
    let fill_ndl = max(dot(n, fill_l), 0.0);

    // Hemisphere sky/ground ambient (matches Three.js HemisphereLight)
    let hemi_t = clamp(n.y * 0.5 + 0.5, 0.0, 1.0);
    // Shade picks up the blue of the sky, so it reads cool against the sun.
    let blue = live.sky_zenith.rgb / max(luminance(live.sky_zenith.rgb), .001) * luminance(live.hemi_sky.rgb);
    let dome = mix(live.hemi_sky.rgb, min(blue, vec3f(1.6)), .20 * (1. - live.key_color.w));
    let ambient = mix(live.hemi_ground.rgb, dome, hemi_t) * live.hemi_sky.w * 0.33;

    // Diffuse response (balanced sun-vs-shadow contrast matching Three.js; cool moonlit foliage grading at night)
    var diff_color = albedo * (1.0 - 0.78 * metallic);
    let sunny = shadow * cloud_shade(world_pos);
    let key_diff = live.key_color.rgb * (live.sun_dir.w * 0.44 * ndl * sunny);
    let fill_diff = live.fill_color.rgb * (live.fill_dir.w * 0.22 * fill_ndl);

    // Blinn-Phong / microfacet-inspired specular (skip on back-lit or fully shadowed fragments)
    let r = clamp(roughness, 0.08, 1.0);
    let f0 = mix(vec3f(0.04), albedo, metallic);
    var spec = vec3f(0.0);
    if ndl_raw > 0.0 && shadow > 0.001 && live.sun_dir.w > 0.001 {
        let h = normalize(sun_l + v);
        let ndh = max(dot(n, h), 0.0);
        let spec_pow = mix(140.0, 6.0, r * r);
        let spec_norm = (spec_pow + 8.0) / 28.0;
        let spec_term = pow(ndh, spec_pow) * spec_norm * (1.0 - r * 0.88) * 0.09;
        spec = f0 * live.key_color.rgb * (live.sun_dir.w * spec_term * ndl_raw * sunny);
    }

    // Subtle rim/ambient sky bounce for metallic surfaces
    let omv = 1.0 - max(dot(n, v), 0.0);
    let omv2 = omv * omv;
    let fresnel = omv2 * omv2;
    let env_spec = f0 * mix(live.hemi_ground.rgb, live.hemi_sky.rgb, hemi_t) * ((1.0 - r) * (0.14 + 0.25 * fresnel));

    var direct = key_diff + fill_diff;
    if live.beacon.w > .001 {
        let delta = live.beacon.xyz - world_pos;
        let d2 = max(.08, dot(delta,delta));
        // Match the harbour's warm 15-unit point light and 1.7 falloff.
        if d2 < 225. {
            let taper = 1. - (d2/225.)*(d2/225.);
            let incidence = max(0., dot(n,delta)*inverseSqrt(d2));
            direct += vec3f(1.,.597,.147) * (.36*live.beacon.w*incidence*taper*taper*pow(d2,-.85));
        }
    }
    direct += lamp_light(world_pos, n);
    // Eyes lose colour in the moonlight but keep it near a lamp.
    let night = live.key_color.w;
    let pale = mix(diff_color, luminance(diff_color) * vec3f(.74, .92, 1.14), night * .58);
    skylight = pale * (ambient + fill_diff) + env_spec;
    return pale * (ambient + key_diff + fill_diff) + diff_color * (direct - key_diff - fill_diff) + spec + env_spec;
}

// Clouds drift over the island and dim the sun below them.
fn cloud_shade(p: vec3f) -> f32 {
    let day = 1. - live.key_color.w;
    if day < .05 { return 1.; }
    let t = live.camera_pos.w;
    let at = (p.xz - live.sun_dir.xz * p.y / max(live.sun_dir.y, .2)) / 74. + vec2f(t * .0042, t * .0026);
    let c = textureSampleLevel(materials, tex_sampler, at, CLOUDS, 1.);
    return 1. - .46 * day * smoothstep(.50, .74, c.r * .72 + c.a * .34);
}

// ============================================================================
// SKY DOME PASS
// ============================================================================
struct SkyOut {
    @builtin(position) position: vec4f,
    @location(0) ndc: vec2f,
};

@vertex fn vs_sky(@builtin(vertex_index) idx: u32) -> SkyOut {
    let pos = array<vec2f, 3>(
        vec2f(-1.0, -1.0),
        vec2f(3.0, -1.0),
        vec2f(-1.0, 3.0),
    );
    let p = pos[idx];
    return SkyOut(vec4f(p, 1.0, 1.0), p);
}

// A cloud's random numbers. Every pixel must get the same answer for the same
// cloud. A fractional hash rounds differently from the next cell over, which
// cut clouds off along a straight upright edge.
fn cloud_lot(cloud: f32, row: i32, salt: i32) -> f32 {
    var h = u32(cloud) * 747796405u + u32(row) * 2654435769u + u32(salt) * 3266489917u;
    h = ((h >> ((h >> 28u) + 4u)) ^ h) * 277803737u;
    return f32(((h >> 22u) ^ h) >> 8u) / 16777216.;
}

// Heaped clouds stand along the horizon, where a town view meets the sky.
// Each is a pile of soft balls with a level foot, worked over with noise.
// `at` is azimuth in turns and elevation in the same unit.
fn heaps(sky_in: vec3f, d: vec3f) -> vec3f {
    var sky = sky_in;
    let flat_at = vec2f(atan2(d.z, d.x), asin(clamp(d.y, -1., 1.))) / 6.2831853;
    if flat_at.y < 0. || flat_at.y > .10 { return sky; }
    let sun = live.sun_dir.xyz;
    let side = normalize(vec3f(-d.z, 0., d.x));
    let light = normalize(vec3f(dot(sun, side), sun.y * .8 + .25, .35 - dot(sun, d) * .8));
    let day = 1. - live.key_color.w;
    let glow = pow(saturate(dot(d, sun)), 6.);
    let air = haze(d);
    let white = mix(live.sky_haze.rgb * 1.25, live.key_color.rgb * (.62 + .36 * live.sun_dir.w), .72 * day);
    let blue = mix(live.sky_haze.rgb, live.sky_zenith.rgb, .34) * mix(.70, .84, day);
    for (var k = 0; k < 2; k++) {
        let row = f32(k);
        // The far row is low and pale, the near row towers behind the town.
        let count = mix(34., 17., row);
        let foot = mix(.002, .007, row);
        let scale = 1. / count;
        let drift = live.camera_pos.w * mix(.00003, .00005, row);
        var at = vec2f(flat_at.x + drift, flat_at.y);
        let fine = textureSampleLevel(materials, tex_sampler, vec2f(at.x * 14., at.y * 14. + row * .37), CLOUDS, 0.);
        let curl = textureSampleLevel(materials, tex_sampler, vec2f(at.x * 41., at.y * 41. - row * .29), CLOUDS, 0.);
        at += (vec2f(fine.r, fine.a) - .5) * scale * .16 + (vec2f(curl.r, curl.a) - .5) * scale * .07;
        let cell = floor(at.x * count);
        var reach = 9.;
        var sum = vec3f(0.);
        var weight = 1e-6;
        for (var c = -1; c <= 1; c++) {
            let id = cell + f32(c);
            let wrapped = id - count * floor((id + .5) / count);
            let h = vec2f(cloud_lot(wrapped, k, 1), cloud_lot(wrapped, k, 2));
            if h.x < .22 { continue; }
            let size = scale * (.22 + .34 * h.y);
            let middle = (id + .30 + .4 * h.x) * scale;
            for (var b = 0; b < 9; b++) {
                let along = f32(b) / 4. - 1.;
                let j = cloud_lot(wrapped, k, 3 + b);
                let arch = 1. - along * along;
                let r = size * (.20 + .30 * arch * (.55 + .75 * j) + .08 * j);
                let ball = vec2f(middle + along * size * 1.45, foot + r * .45 + arch * size * (.18 + .75 * j * h.y));
                let q = (at - ball) / r;
                let gap = length(q) - 1.;
                reach = min(reach, gap * r / size);
                let z = sqrt(max(0., 1. - dot(q, q)));
                let w = exp(min(z * r / size * 16., 20.)) * step(gap, 0.);
                sum += vec3f(q, z + .15) * w;
                weight += w;
            }
        }
        let cover = smoothstep(.035, -.045, reach) * smoothstep(foot - .004, foot + .003, at.y);
        if cover < .004 { continue; }
        let n = normalize(sum / weight + vec3f(0., 0., .05));
        let rise = smoothstep(foot, foot + scale * .55, at.y);
        var lit = saturate(dot(n, light) * .62 + .30 + (fine.r - .5) * .55 + (curl.r - .5) * .35);
        lit *= mix(.55, 1., rise);
        var cloud = mix(blue, white, smoothstep(.08, .86, lit));
        cloud += live.sky_glow.rgb * live.sky_zenith.w * glow * smoothstep(-.30, .0, reach) * .9;
        cloud = mix(cloud, air, mix(.60, .22, row) + .40 * smoothstep(.022, .0, at.y));
        sky = mix(sky, cloud, cover * mix(.80, .96, row));
    }
    return sky;
}

@fragment fn fs_sky(i: SkyOut) -> @location(0) vec4f {
    let far = live.inv_vp * vec4f(i.ndc, 1., 1.);
    let d = normalize(far.xyz / far.w - live.camera_pos.xyz);
    let disc = smoothstep(.99955, .9998, dot(d, live.sun_dir.xyz)) * (1. - live.key_color.w * .8);
    return vec4f(present(heaps(sky_at(d, 0.), d) + live.key_color.rgb * disc * 9.), 0.);
}
